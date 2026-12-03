import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizarCpf, exigirDocumento } from './documento.service.js';
test('CPF normalizado e dígitos verificadores',()=>{
    assert.equal(normalizarCpf('529.982.247-25'),'52998224725');
    for(const cpf of ['00000000000','52998224726','123','529x98224725']) assert.throws(()=>normalizarCpf(cpf));
});
test('documento obrigatório: CPF ou CNPJ',()=>{
    assert.throws(()=>exigirDocumento({}));
    assert.throws(()=>exigirDocumento({cpf:null,cnpj:null}));
    assert.doesNotThrow(()=>exigirDocumento({cpf:'52998224725'}));
    assert.doesNotThrow(()=>exigirDocumento({cnpj:'11222333000181'}));
});
