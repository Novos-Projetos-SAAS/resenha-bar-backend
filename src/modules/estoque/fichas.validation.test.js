import test from 'node:test';
import assert from 'node:assert/strict';
import { validarFicha, validarEmbalagem, calcularDisponibilidade, calcularConsumo } from './fichas.validation.js';
test('embalagem tem fator positivo e respeita unidade base',()=>{
    assert.deepEqual(validarEmbalagem({nome:' Caixa ',fator:'24'},'UN'),{nome:'Caixa',fator:'24.000'});
    assert.equal(validarEmbalagem({nome:'Pacote',fator:'0.400'},'KG').fator,'0.400');
    for(const fator of ['0','-1','0.5','1.0001'])assert.throws(()=>validarEmbalagem({nome:'Caixa',fator},'UN'));
});
test('ficha sem ingredientes desativa controle e duplicidade é rejeitada',()=>{
    assert.deepEqual(validarFicha({itens:[]}),[]);
    assert.throws(()=>validarFicha({itens:[{item_estoque_id:1,quantidade:'1'},{item_estoque_id:1,quantidade:'2'}]}));
    assert.throws(()=>validarFicha({itens:[{item_estoque_id:1,quantidade:'0'}]}));
});
const ficha=[{produto_id:1,item_estoque_id:2,quantidade:'0.125',unidade:'KG',saldo:'1.000',ativo:true},{produto_id:1,item_estoque_id:3,quantidade:'2',unidade:'UN',saldo:'9',ativo:true}];
test('disponibilidade é limitada pelo ingrediente mais escasso',()=>{
    assert.equal(calcularDisponibilidade(ficha),4);
    assert.equal(calcularDisponibilidade([]),null);
    assert.equal(calcularDisponibilidade([{...ficha[0],ativo:false}]),0);
    assert.equal(calcularDisponibilidade([{...ficha[0],saldo:'0.124'}]),0);
});
test('agrega consumo entre produtos e preserva detalhe por linha',()=>{
    const r=calcularConsumo([...ficha,{...ficha[0],produto_id:2,quantidade:'0.050'}],[{id:10,produto_id:1,quantidade:2},{id:11,produto_id:2,quantidade:3},{id:12,produto_id:9,quantidade:1}]);
    assert.deepEqual(r.itens,[{item_estoque_id:2,quantidade:'-0.400'},{item_estoque_id:3,quantidade:'-4.000'}]);
    assert.equal(r.consumos.length,3);
    assert.equal(r.consumos[2].linha_id,11);
});
test('consumo rejeita unidade fracionada, item inativo e quantidade inválida',()=>{
    assert.throws(()=>calcularConsumo([{...ficha[1],quantidade:'0.5'}],[{produto_id:1,quantidade:1}]));
    assert.throws(()=>calcularConsumo([{...ficha[0],ativo:false}],[{produto_id:1,quantidade:1}]));
    assert.throws(()=>calcularConsumo(ficha,[{produto_id:1,quantidade:0}]));
});
