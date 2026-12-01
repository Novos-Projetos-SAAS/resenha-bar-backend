import test from 'node:test';
import assert from 'node:assert/strict';
import { agruparDevolucaoVenda } from './consumo-venda.service.js';

test('devolução usa snapshots originais e agrega insumo compartilhado sem arredondar',()=>{
    const r=agruparDevolucaoVenda([{operacao_id:7,item_estoque_id:2,quantidade:'0.125'},{operacao_id:7,item_estoque_id:1,quantidade:'3'},{operacao_id:7,item_estoque_id:2,quantidade:'0.200'}]);
    assert.deepEqual(r,{operacao_original_id:7,itens:[{item_estoque_id:1,quantidade:'3.000'},{item_estoque_id:2,quantidade:'0.325'}]});
});
test('vendas antigas e sem ficha não geram reposição fictícia',()=>assert.equal(agruparDevolucaoVenda([]),null));
test('rejeita snapshots inconsistentes',()=>{
    const c={operacao_id:1,item_estoque_id:2,quantidade:'1'};
    assert.throws(()=>agruparDevolucaoVenda([c,{...c,operacao_id:2}]),{statusCode:409});
    assert.throws(()=>agruparDevolucaoVenda([{...c,quantidade:'0'}]),{statusCode:409});
});
