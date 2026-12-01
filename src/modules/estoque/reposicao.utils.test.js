import test from 'node:test';
import assert from 'node:assert/strict';
import { tipoAlerta,sugestaoCompra,decidirAlerta } from './reposicao.utils.js';
const item={ativo:true,saldo:'12.000',estoque_minimo:'24.000',estoque_ideal:'72.000'};
test('baixo inclui limite; saldo zero tem prioridade',()=>{
    assert.equal(tipoAlerta(item),'ESTOQUE_BAIXO');
    assert.equal(tipoAlerta({...item,saldo:'24'}),'ESTOQUE_BAIXO');
    assert.equal(tipoAlerta({...item,saldo:'0'}),'ESTOQUE_ESGOTADO');
    assert.equal(tipoAlerta({...item,saldo:'25'}),null);
    assert.equal(tipoAlerta({...item,ativo:false}),null);
});
test('sugestão respeita ideal opcional e precisão',()=>{
    assert.equal(sugestaoCompra(item),'60.000');
    assert.equal(sugestaoCompra({...item,saldo:'0.125',estoque_minimo:'0.500',estoque_ideal:'1.000'}),'0.875');
    assert.equal(sugestaoCompra({...item,estoque_ideal:null}),null);
    assert.equal(sugestaoCompra({...item,saldo:'24',estoque_ideal:'24'}),null);
    assert.equal(sugestaoCompra({...item,saldo:'25'}),null);
});
test('cria alerta ao entrar no nível baixo, não repete, resolve ao recuperar',()=>{
    const p={tipo:'ESTOQUE_BAIXO'};
    assert.deepEqual(decidirAlerta(item,null),{resolver:false,criar:true,tipo:'ESTOQUE_BAIXO'});
    assert.deepEqual(decidirAlerta(item,p),{resolver:false,criar:false,tipo:'ESTOQUE_BAIXO'});
    assert.deepEqual(decidirAlerta({...item,saldo:'0'},p),{resolver:true,criar:true,tipo:'ESTOQUE_ESGOTADO'});
    assert.deepEqual(decidirAlerta({...item,saldo:'48'},p),{resolver:true,criar:false,tipo:null});
    assert.deepEqual(decidirAlerta({...item,ativo:false},p),{resolver:true,criar:false,tipo:null});
});
