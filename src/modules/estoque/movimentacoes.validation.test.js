import test from 'node:test';
import assert from 'node:assert/strict';
import { prepararMovimentacaoManual, permissaoManual, validarHistorico } from './movimentacoes.validation.js';
const base = { tipo: 'COMPRA', chave_idempotencia: '1234567890123456', itens: [{ item_estoque_id: '2', quantidade: '24' }] };
test('manual deriva identidade e namespace no servidor', () => {
    const a = prepararMovimentacaoManual(base, 5);
    assert.equal(a.usuario_id, 5);
    assert.equal(a.chave_idempotencia, 'manual:5:1234567890123456');
    assert.deepEqual(a.itens, [{ item_estoque_id: 2, quantidade: '24.000' }]);
    assert.notEqual(a.chave_idempotencia, prepararMovimentacaoManual(base, 6).chave_idempotencia);
});
test('bloqueia campos internos e tipos automáticos', () => {
    for (const tipo of ['VENDA_RAPIDA','PEDIDO_COMANDA','PEDIDO_QR','ESTORNO','toString']) assert.throws(() => permissaoManual(tipo));
    for (const campo of ['usuario_id','saldo','operacao_original_id','request_hash']) assert.throws(() => prepararMovimentacaoManual({...base,[campo]:1},5));
    assert.throws(() => prepararMovimentacaoManual({...base,itens:[{...base.itens[0],saldo:0}]},5));
});
test('permissões são específicas e saídas exigem sinal negativo e motivo', () => {
    assert.equal(permissaoManual('INICIAL'),'estoque.entrada');
    assert.equal(permissaoManual('PERDA'),'estoque.saida');
    assert.equal(permissaoManual('AJUSTE'),'estoque.ajustar');
    assert.throws(() => prepararMovimentacaoManual({...base,tipo:'PERDA',motivo:'Quebra'},5));
    const saida = {...base,tipo:'PERDA',itens:[{item_estoque_id:2,quantidade:'-1'}]};
    assert.throws(() => prepararMovimentacaoManual(saida,5));
    assert.equal(prepararMovimentacaoManual({...saida,motivo:'Quebra'},5).itens[0].quantidade,'-1.000');
});
test('referência fiscal e fornecedor opcionais', () => {
    assert.equal(prepararMovimentacaoManual(base,5).origem_tipo,null);
    const d = prepararMovimentacaoManual({...base,origem_tipo:'NOTA_FISCAL',origem_referencia:'000123',fornecedor_id:'3'},5);
    assert.equal(d.origem_referencia,'000123');
    assert.equal(d.fornecedor_id,3);
    assert.throws(() => prepararMovimentacaoManual({...base,origem_referencia:'123'},5));
    assert.throws(() => prepararMovimentacaoManual({...base,origem_tipo:'PEDIDO'},5));
});
test('histórico valida datas civis, tipo e paginação', () => {
    assert.equal(validarHistorico({inicio:'2026-11-01',fim:'2026-11-30',tipo:'PEDIDO_QR'}).tipo,'PEDIDO_QR');
    for (const q of [{inicio:'2026-02-30'},{inicio:'2026-12-01',fim:'2026-11-01'},{limite:101},{tipo:'INVALIDO'},{item_estoque_id:'abc'}]) assert.throws(() => validarHistorico(q));
});
