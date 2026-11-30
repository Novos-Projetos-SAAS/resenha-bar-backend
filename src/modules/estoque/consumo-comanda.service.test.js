import test from 'node:test';
import assert from 'node:assert/strict';
import { baixarEstoqueComanda, devolverEstoqueComanda, validarReposicao, exigirPermissaoReposicao } from './consumo-comanda.service.js';
import { registrarMovimentacao } from './estoque.service.js';

// Executor em memória para validar o encadeamento de gravações e snapshots.
// Não simula bloqueios reais do PostgreSQL nem comprova concorrência/rollback.
function banco() {
    const dados={
        itens_estoque:[{id:1,nome:'Cerveja',unidade:'UN',saldo:'10.000',ativo:true}],
        produtos_estoque:[{produto_id:1,item_estoque_id:1,quantidade:'1.000'},{produto_id:2,item_estoque_id:1,quantidade:'6.000'}],
        estoque_operacoes:[],estoque_movimentacoes:[],estoque_consumos_comanda:[]
    };
    function trx(tabela) {
        const filtros=[];
        let insercao,atualizacao;
        const q={};
        const campos=(r,k)=>r[k.split('.').at(-1)];
        const ler=()=>{
            if(tabela==='produtos_estoque as pe')return dados.produtos_estoque.map(p=>({...p,...dados.itens_estoque.find(i=>i.id===p.item_estoque_id),quantidade:p.quantidade}));
            if(tabela==='estoque_movimentacoes as m')return dados.estoque_movimentacoes.map(m=>({...m,...Object.fromEntries(Object.entries(dados.estoque_operacoes.find(o=>o.id===m.operacao_id)||{}).filter(([k])=>['operacao_original_id','tipo'].includes(k)))}));
            return dados[tabela]||[];
        };
        function executar(){
            const linhas=ler().filter(r=>filtros.every(f=>f(r)));
            if(insercao!==undefined){
                const novas=(Array.isArray(insercao)?insercao:[insercao]).map(v=>({id:dados[tabela].length+1,...v}));
                for(const n of novas){n.id=dados[tabela].length+1;dados[tabela].push(n);}
                return novas;
            }
            if(atualizacao!==undefined){linhas.forEach(r=>Object.assign(r,atualizacao));return linhas;}
            return linhas.map(r=>({...r}));
        }
        q.where=(k,v)=>{if(typeof k==='object')for(const [a,b] of Object.entries(k))filtros.push(r=>campos(r,a)===b);else filtros.push(r=>campos(r,k)===v);return q;};
        q.whereIn=(k,ids)=>{filtros.push(r=>ids.includes(campos(r,k)));return q;};
        for(const m of ['join','select','orderBy','forUpdate'])q[m]=()=>q;
        q.first=async()=>executar()[0];
        q.insert=v=>{insercao=v;return q;};
        q.update=v=>{atualizacao=v;return q;};
        q.returning=async()=>executar();
        q.then=(ok,err)=>Promise.resolve().then(executar).then(ok,err);
        return q;
    }
    trx.fn={now:()=> 'agora'};
    trx.raw=async()=>({});
    return {dados,trx};
}
const meta={tipo:'PEDIDO_COMANDA',usuario_id:8,origem_tipo:'PEDIDO',referencia:10};
const linhas=[{id:101,produto_id:1,quantidade:2},{id:102,produto_id:2,quantidade:1}];

test('baixa agregada mantém snapshot separado por item; replay não duplica',async()=>{
    const {dados,trx}=banco();
    const primeira=await baixarEstoqueComanda(trx,linhas,meta);
    assert.equal(dados.itens_estoque[0].saldo,'2.000');
    assert.deepEqual(dados.estoque_consumos_comanda.map(c=>[c.item_comanda_id,c.quantidade]),[[101,'2.000'],[102,'6.000']]);
    assert.equal(dados.estoque_movimentacoes.length,1);
    const repetida=await baixarEstoqueComanda(trx,linhas,meta);
    assert.equal(repetida.repetida,true);
    assert.equal(dados.itens_estoque[0].saldo,'2.000');
    assert.equal(dados.estoque_consumos_comanda.length,2);
    assert.equal(primeira.operacao.id,repetida.operacao.id);
});
test('devolução usa consumo original mesmo após ficha alterada e é idempotente',async()=>{
    const {dados,trx}=banco();
    await baixarEstoqueComanda(trx,linhas,meta);
    dados.produtos_estoque[0].quantidade='5.000';
    const [r]=await devolverEstoqueComanda(trx,[linhas[0]],8,'Devolução intacta');
    assert.equal(dados.itens_estoque[0].saldo,'4.000');
    assert.equal(r.operacao.tipo,'ESTORNO');
    assert.equal(r.operacao.operacao_original_id,1);
    await devolverEstoqueComanda(trx,[linhas[0]],8,'Devolução intacta');
    assert.equal(dados.itens_estoque[0].saldo,'4.000');
    await assert.rejects(registrarMovimentacao(trx,{
        tipo:'ESTORNO',usuario_id:8,operacao_original_id:1,chave_idempotencia:'tentativa-excedente',
        origem_tipo:'ITEM_COMANDA',origem_referencia:'102',motivo:'Excesso',
        itens:[{item_estoque_id:1,quantidade:'7'}]
    }),{statusCode:409});
    assert.equal(dados.itens_estoque[0].saldo,'4.000');
});
test('produto sem ficha e item anterior à migration não geram movimentos',async()=>{
    const {dados,trx}=banco();
    assert.equal(await baixarEstoqueComanda(trx,[{id:1,produto_id:99,quantidade:1}],meta),null);
    assert.deepEqual(await devolverEstoqueComanda(trx,[{id:1}],8,'Devolução'),[]);
    assert.equal(dados.estoque_operacoes.length,0);
});
test('pedido acima do saldo não grava operação de estoque',async()=>{
    const {dados,trx}=banco();
    await assert.rejects(baixarEstoqueComanda(trx,[{id:103,produto_id:2,quantidade:2}],meta),{statusCode:409});
    assert.equal(dados.itens_estoque[0].saldo,'10.000');
    assert.equal(dados.estoque_operacoes.length,0);
});
test('devolução é opt-in, exige justificativa e autorização específica',()=>{
    assert.deepEqual(validarReposicao(),{repor_estoque:false,motivo:null});
    assert.throws(()=>validarReposicao({repor_estoque:'true'}));
    assert.throws(()=>validarReposicao({repor_estoque:true,motivo:' '}));
    const chamadas=[];
    const middleware=exigirPermissaoReposicao(p=>(req,res,next)=>{chamadas.push(p);next();});
    middleware({body:{repor_estoque:true,motivo:'Intacto'}},{},()=>{chamadas.push('next');});
    assert.deepEqual(chamadas,['estoque.estornar','next']);
});
