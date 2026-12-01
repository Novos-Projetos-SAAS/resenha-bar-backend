import test from 'node:test';
import assert from 'node:assert/strict';
import { validarCriacao, validarContagem, validarLancamento, calcularAjustes, referenciaMudou } from './inventario.validation.js';
const linha={item_estoque_id:1,nome_snapshot:'Cerveja',unidade_snapshot:'UN',saldo_referencia:'48.000',movimento_referencia_id:3,contagem:'46.000'};
const atual={id:1,ativo:true,saldo:'48.000',movimento_id:3};
test('contagem zero é válida; negativos e unidade fracionada não',()=>{
    assert.equal(validarContagem('0','UN'),'0.000');
    assert.equal(validarContagem('1.125','KG'),'1.125');
    assert.throws(()=>validarContagem('-1','UN'));
    assert.throws(()=>validarContagem('1.5','UN'));
});
test('ajuste calcula diferença, ignora zero e exige contagem de todos',()=>{
    assert.deepEqual(calcularAjustes([linha],[atual]),[{item_estoque_id:1,quantidade:'-2.000'}]);
    assert.deepEqual(calcularAjustes([{...linha,contagem:'50'}],[atual]),[{item_estoque_id:1,quantidade:'2.000'}]);
    assert.deepEqual(calcularAjustes([{...linha,contagem:'48'}],[atual]),[]);
    assert.throws(()=>calcularAjustes([{...linha,contagem:null}],[atual]),{status:409});
});
test('movimento posterior invalida referência mesmo com saldo igual',()=>{
    assert.equal(referenciaMudou(linha,{...atual,movimento_id:4}),true);
    assert.throws(()=>calcularAjustes([linha],[{...atual,movimento_id:4}]),{status:409});
    assert.throws(()=>calcularAjustes([linha],[{...atual,saldo:'47'}]),{status:409});
    assert.throws(()=>calcularAjustes([linha],[{...atual,ativo:false}]),{status:409});
});
test('criação ordena IDs e impede duplicidade ou campos internos',()=>{
    const b={chave:'inventario-123456789',itens:[2,1]};
    assert.deepEqual(validarCriacao(b).ids,[1,2]);
    assert.throws(()=>validarCriacao({...b,itens:[1,1]}));
    assert.throws(()=>validarCriacao({...b,usuario_id:1}));
});
test('lançamento versionado distingue contagem zero de ausência',()=>{
    const b={versao:2,itens:[{item_estoque_id:1,contagem:'0'},{item_estoque_id:2,contagem:null}]};
    assert.deepEqual(validarLancamento(b).itens.map(i=>i.contagem),['0.000',null]);
    assert.throws(()=>validarLancamento({...b,versao:0}));
    assert.throws(()=>validarLancamento({...b,itens:[{...b.itens[0],saldo_referencia:'10'}]}));
});
