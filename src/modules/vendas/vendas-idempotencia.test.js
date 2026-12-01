import test from 'node:test';
import assert from 'node:assert/strict';
import { validarChaveVenda, hashVenda, buscarReplayVenda } from './vendas-idempotencia.js';
const chave='venda-123456789012345';
const entrada={itens:[{produto_id:1,quantidade:2,observacao:null}],observacao:null,pagamentos:[{metodo_pagamento_id:1,valor:20,valor_recebido:30}]};
test('chave é obrigatória e tem formato limitado',()=>{
    assert.equal(validarChaveVenda(chave),chave);
    for(const v of [null,'x','a'.repeat(101),'chave com espaços 1234'])assert.throws(()=>validarChaveVenda(v));
});
test('hash estável e sensível a itens, pagamentos e observações',()=>{
    const h=hashVenda(entrada);
    assert.equal(hashVenda(structuredClone(entrada)),h);
    assert.notEqual(hashVenda({...entrada,itens:[{produto_id:1,quantidade:3}]}),h);
    assert.notEqual(hashVenda({...entrada,pagamentos:[{...entrada.pagamentos[0],valor_recebido:40}]}),h);
    assert.notEqual(hashVenda({...entrada,observacao:'Teste'}),h);
});
function executor(registro) {
    const chamadas=[];
    const trx=t=>{
        chamadas.push(t);
        const q={where:()=>q,first:async()=>t==='vendas_idempotencia'?registro:{id:8,status:'Cancelada'},orderBy:async()=>[]};
        return q;
    };
    trx.raw=async(sql,args)=>{chamadas.push(args[0]);};
    return {trx,chamadas};
}
test('replay precede caixa e não recria venda mesmo se cancelada',async()=>{
    const h=hashVenda(entrada),a=executor({request_hash:h,venda_id:8});
    const r=await buscarReplayVenda(a.trx,4,chave,h);
    assert.equal(r.repetida,true);assert.equal(r.venda.status,'Cancelada');
    assert.deepEqual(a.chamadas,['venda-rapida:4:'+chave,'vendas_idempotencia','vendas','vendas_itens','vendas_pagamentos']);
});
test('chave conflitante falha antes de consultar venda e chave nova retorna null',async()=>{
    const a=executor({request_hash:'outro',venda_id:8});
    await assert.rejects(buscarReplayVenda(a.trx,4,chave,hashVenda(entrada)),{statusCode:409});
    assert.equal(a.chamadas.length,2);
    assert.equal(await buscarReplayVenda(executor(null).trx,5,chave,hashVenda(entrada)),null);
});
