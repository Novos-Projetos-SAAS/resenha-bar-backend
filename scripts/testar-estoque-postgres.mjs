// Executar manualmente; não faz parte de npm test. Usa somente um schema descartável
// em banco PostgreSQL local de homologação. Nunca lê DATABASE_URL ou o .env.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import knex from 'knex';
import { registrarOperacao, registrarMovimentacao } from '../src/modules/estoque/estoque.service.js';
import { baixarEstoqueComanda, devolverEstoqueComanda } from '../src/modules/estoque/consumo-comanda.service.js';
import { baixarEstoqueVenda, devolverEstoqueVenda } from '../src/modules/estoque/consumo-venda.service.js';
import { buscarReplayVenda, hashVenda } from '../src/modules/vendas/vendas-idempotencia.js';
import { reconciliarAlertaItem } from '../src/modules/estoque/alertas-estoque.service.js';

const url = process.env.ESTOQUE_TEST_DATABASE_URL;
if (!url) throw new Error('Defina ESTOQUE_TEST_DATABASE_URL para o PostgreSQL local de homologação.');
const u = new URL(url);
if (!['postgres:','postgresql:'].includes(u.protocol) || !['localhost','127.0.0.1','[::1]'].includes(u.hostname) ||
    u.pathname !== '/resenha_bar_homologacao' || u.search || u.hash) {
    throw new Error('Por segurança, use apenas PostgreSQL local e banco resenha_bar_homologacao, sem parâmetros na URL.');
}
const schema = 'estoque_teste_' + randomUUID().replaceAll('-','');
const admin = knex({client:'pg',connection:url,pool:{min:0,max:1}});
let db;
let criado=false;
const teste = async (nome, fn) => { await fn(); console.log('OK — '+nome); };
const unique = () => randomUUID();
try {
    assert.equal((await admin.raw('SELECT current_database() AS nome')).rows[0].nome,'resenha_bar_homologacao');
    await admin.schema.createSchema(schema);
    criado=true;
    db=knex({client:'pg',connection:url,searchPath:[schema],pool:{min:0,max:6},
        migrations:{directory:fileURLToPath(new URL('../src/database/migrations/',import.meta.url)),schemaName:schema}});
    assert.equal((await db.raw('SELECT current_schema() AS nome')).rows[0].nome,schema);
    await teste('migrations completas em schema vazio',async()=>{const [,arquivos]=await db.migrate.latest();assert.equal(arquivos.length,26);});
    await teste('fornecedor exige CPF ou CNPJ e impede CPF duplicado',async()=>{
        await assert.rejects(db('fornecedores').insert({nome:'Sem documento'}),{code:'23514'});
        const [f]=await db('fornecedores').insert({nome:'Pessoa física de teste',cpf:'52998224725'}).returning('*');
        assert.equal(f.cpf,'52998224725');
        await assert.rejects(db('fornecedores').insert({nome:'CPF duplicado',cpf:'52998224725'}),{code:'23505'});
        await assert.rejects(db('fornecedores').where({id:f.id}).update({cpf:null}),{code:'23514'});
        await db('fornecedores').insert({nome:'Pessoa jurídica de teste',cnpj:'11222333000181'});
    });
    const [cargo]=await db('cargos').insert({nome:'Admin',descricao:'Homologação'}).returning('*');
    const [usuario]=await db('usuarios').insert({nome:'Operador fictício',email:'teste@example.invalid',senha_hash:'nao-utilizavel',cargo_id:cargo.id}).returning('*');
    const [categoria]=await db('categorias_produtos').insert({nome:'Bebidas teste'}).returning('*');
    const [produto]=await db('produtos').insert({nome:'Cerveja teste',preco:'10.00',categoria_produtos_id:categoria.id}).returning('*');
    const [item]=await db('itens_estoque').insert({nome:'Cerveja teste',unidade:'UN',estoque_minimo:'2',estoque_ideal:'10'}).returning('*');
    const [outro]=await db('itens_estoque').insert({nome:'Gelo teste',unidade:'KG'}).returning('*');
    const [caixa]=await db('caixas').insert({usuario_abertura_id:usuario.id}).returning('*');
    const [mesa]=await db('mesas').insert({numero:1}).returning('*');
    const [comanda]=await db('comandas').insert({mesa_id:mesa.id,caixa_id:caixa.id}).returning('*');
    await db('produtos_estoque').insert({produto_id:produto.id,item_estoque_id:item.id,quantidade:'1'});
    const saldo=async(id=item.id)=>(await db('itens_estoque').where({id}).first()).saldo;
    const compra=(q,chave=unique())=>({tipo:'COMPRA',usuario_id:usuario.id,chave_idempotencia:chave,itens:[{item_estoque_id:item.id,quantidade:q}]});
    await teste('entrada, documento e replay sem duplicidade',async()=>{
        const payload={...compra('10'),origem_tipo:'NOTA_FISCAL',origem_referencia:'000123'};
        const a=await registrarOperacao(db,payload),b=await registrarOperacao(db,payload);
        assert.equal(a.movimentacoes[0].saldo_anterior,'0.000');assert.equal(a.movimentacoes[0].saldo_posterior,'10.000');
        assert.equal(b.repetida,true);assert.equal(b.operacao.id,a.operacao.id);assert.equal(await saldo(),'10.000');
        await assert.rejects(registrarOperacao(db,{...payload,itens:[{item_estoque_id:item.id,quantidade:'11'}]}),{statusCode:409});
        await assert.rejects(db('estoque_movimentacoes').where({id:a.movimentacoes[0].id}).update({quantidade:'1'}));
    });
    await teste('rollback de operação com mercadoria insuficiente',async()=>{
        await assert.rejects(registrarOperacao(db,{tipo:'AJUSTE',usuario_id:usuario.id,chave_idempotencia:unique(),motivo:'Teste',itens:[{item_estoque_id:item.id,quantidade:'-1'},{item_estoque_id:outro.id,quantidade:'-0.001'}]}),{statusCode:409});
        assert.equal(await saldo(),'10.000');assert.equal(await saldo(outro.id),'0.000');
    });
    await teste('duas baixas concorrentes não deixam saldo negativo',async()=>{
        const saida=()=>registrarOperacao(db,{tipo:'PERDA',usuario_id:usuario.id,motivo:'Teste concorrente',chave_idempotencia:unique(),itens:[{item_estoque_id:item.id,quantidade:'-6'}]});
        const r=await Promise.allSettled([saida(),saida()]);
        assert.equal(r.filter(x=>x.status==='fulfilled').length,1);
        assert.equal(r.find(x=>x.status==='rejected').reason.statusCode,409);
        assert.equal(await saldo(),'4.000');
    });
    await teste('comanda baixa e devolve snapshot, não ficha atual',async()=>{
        let linha;
        await db.transaction(async trx=>{
            await trx('produtos').where({id:produto.id}).forUpdate().first();
            [linha]=await trx('itens_comanda').insert({comanda_id:comanda.id,produto_id:produto.id,quantidade:2,preco_unitario:'10.00'}).returning('*');
            await baixarEstoqueComanda(trx,[linha],{tipo:'PEDIDO_COMANDA',usuario_id:usuario.id,origem_tipo:'ITEM_COMANDA',referencia:linha.id});
        });
        assert.equal(await saldo(),'2.000');
        await db('produtos_estoque').where({produto_id:produto.id,item_estoque_id:item.id}).update({quantidade:'3'});
        await db.transaction(trx=>devolverEstoqueComanda(trx,[linha],usuario.id,'Mercadoria intacta'));
        assert.equal(await saldo(),'4.000');
        await db.transaction(trx=>devolverEstoqueComanda(trx,[linha],usuario.id,'Mercadoria intacta'));
        assert.equal(await saldo(),'4.000');
        await db('produtos_estoque').where({produto_id:produto.id,item_estoque_id:item.id}).update({quantidade:'1'});
    });
    await teste('venda rápida: snapshot, replay e estorno',async()=>{
        let venda;
        const chave=unique(), hash=hashVenda({itens:[{produto_id:produto.id,quantidade:2}],pagamentos:[{metodo_pagamento_id:1,valor:20}]});
        await db.transaction(async trx=>{
            assert.equal(await buscarReplayVenda(trx,usuario.id,chave,hash),null);
            await trx('produtos').where({id:produto.id}).forUpdate().first();
            [venda]=await trx('vendas').insert({caixa_id:caixa.id,usuario_id:usuario.id,valor_total:'20.00',metodo_pagamento:'Pix'}).returning('*');
            const linhas=await trx('vendas_itens').insert({venda_id:venda.id,produto_id:produto.id,produto_nome:produto.nome,quantidade:2,preco_unitario:'10.00',subtotal:'20.00'}).returning('*');
            await baixarEstoqueVenda(trx,venda,linhas,usuario.id);
            await trx('vendas_idempotencia').insert({usuario_id:usuario.id,chave,request_hash:hash,venda_id:venda.id});
        });
        assert.equal(await saldo(),'2.000');
        const replay=await db.transaction(trx=>buscarReplayVenda(trx,usuario.id,chave,hash));
        assert.equal(replay.venda.id,venda.id);assert.equal(replay.repetida,true);
        await db.transaction(trx=>devolverEstoqueVenda(trx,venda,usuario.id,'Devolução física'));
        assert.equal(await saldo(),'4.000');
        await db.transaction(trx=>devolverEstoqueVenda(trx,venda,usuario.id,'Devolução física'));
        assert.equal(await saldo(),'4.000');
    });
    await teste('falha de baixa reverte inserção do pedido',async()=>{
        const antes=Number((await db('itens_comanda').count({total:'*'}).first()).total);
        await assert.rejects(db.transaction(async trx=>{
            const [linha]=await trx('itens_comanda').insert({comanda_id:comanda.id,produto_id:produto.id,quantidade:99,preco_unitario:'10.00'}).returning('*');
            await baixarEstoqueComanda(trx,[linha],{tipo:'PEDIDO_COMANDA',usuario_id:usuario.id,origem_tipo:'ITEM_COMANDA',referencia:linha.id});
        }),{statusCode:409});
        assert.equal(Number((await db('itens_comanda').count({total:'*'}).first()).total),antes);
        assert.equal(await saldo(),'4.000');
    });
    await teste('alerta não duplica e resolve depois de reabastecer',async()=>{
        await registrarOperacao(db,{tipo:'PERDA',usuario_id:usuario.id,motivo:'Teste alerta',chave_idempotencia:unique(),itens:[{item_estoque_id:item.id,quantidade:'-3'}]});
        const eventos=[];
        const emissor={emitirNova:n=>eventos.push(['nova',n.id]),emitirResolucao:n=>eventos.push(['resolvida',n.id])};
        await reconciliarAlertaItem(db,item.id,emissor);await reconciliarAlertaItem(db,item.id,emissor);
        assert.equal(eventos.length,1);
        assert.equal(Number((await db('notificacoes').where({item_estoque_id:item.id}).whereNull('resolvida_em').count({total:'*'}).first()).total),1);
        await registrarOperacao(db,compra('5'));await reconciliarAlertaItem(db,item.id,emissor);
        assert.deepEqual(eventos.map(e=>e[0]),['nova','resolvida']);
        assert.equal(Number((await db('notificacoes').where({item_estoque_id:item.id}).whereNull('resolvida_em').count({total:'*'}).first()).total),0);
    });
    console.log('Integração PostgreSQL concluída.');
} finally {
    try {if(db)await db.destroy();} finally {
        try {if(criado)await admin.schema.dropSchema(schema,true);} finally {await admin.destroy();}
    }
}
