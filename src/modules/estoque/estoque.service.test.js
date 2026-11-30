import test from 'node:test';
import assert from 'node:assert/strict';
import { paraMilesimos, deMilesimos, calcularMovimento, normalizarOperacao, EstoqueErro } from './estoque.service.js';

const entrada = (overrides = {}) => ({
    tipo: 'COMPRA', usuario_id: 1, chave_idempotencia: 'compra:abc',
    itens: [{ item_estoque_id: 1, quantidade: '2.500' }], ...overrides
});

test('conversão decimal exata e simétrica', () => {
    for (const [valor, milesimos, formato] of [['0.001', 1n, '0.001'], ['0.1', 100n, '0.100'], ['-2.123', -2123n, '-2.123'], ['999999999999.999', 999999999999999n, '999999999999.999']]) {
        assert.equal(paraMilesimos(valor), milesimos);
        assert.equal(deMilesimos(milesimos), formato);
    }
});

test('não aceita arredondamento, NaN, expoente textual ou extrapolação', () => {
    for (const valor of ['0.0001', '1e3', '1,2', '1000000000000', NaN, Infinity, null, true]) {
        assert.throws(() => paraMilesimos(valor), EstoqueErro);
    }
    assert.throws(() => deMilesimos(1000000000000000n), EstoqueErro);
});

test('entrada, baixa e saldo zero são exatos', () => {
    assert.deepEqual(calcularMovimento('0.100', '0.200', 'KG'), { saldo_anterior: '0.100', quantidade: '0.200', saldo_posterior: '0.300' });
    assert.deepEqual(calcularMovimento('3', '-3', 'UN'), { saldo_anterior: '3.000', quantidade: '-3.000', saldo_posterior: '0.000' });
});

test('bloqueia saldo negativo, movimento zero, unidade inválida e unidade fracionada', () => {
    assert.throws(() => calcularMovimento('2', '-3', 'UN'), { status: 409 });
    assert.throws(() => calcularMovimento('2', '0', 'UN'), EstoqueErro);
    assert.throws(() => calcularMovimento('2', '1', 'CX'), EstoqueErro);
    assert.throws(() => calcularMovimento('2', '0.5', 'UN'), EstoqueErro);
    assert.throws(() => calcularMovimento('999999999999.999', '0.001', 'KG'), EstoqueErro);
});

test('agrega mercadorias repetidas e ordena por identificador', () => {
    const resultado = normalizarOperacao(entrada({ itens: [
        { item_estoque_id: 9, quantidade: '1.25' },
        { item_estoque_id: 2, quantidade: '3' },
        { item_estoque_id: 9, quantidade: '0.75' }
    ] }));
    assert.deepEqual(resultado.itens, [{ item_estoque_id: 2, quantidade: '3.000' }, { item_estoque_id: 9, quantidade: '2.000' }]);
});

test('a normalização é estável para tentativas equivalentes', () => {
    assert.deepEqual(normalizarOperacao(entrada()), normalizarOperacao(entrada({ itens: [{ item_estoque_id: 1, quantidade: '2.5' }] })));
});

test('fornecedor, documento e data do recebimento são opcionais', () => {
    const resultado = normalizarOperacao(entrada());
    assert.equal(resultado.fornecedor_id, null);
    assert.equal(resultado.origem_tipo, null);
    assert.equal(resultado.origem_referencia, null);
    assert.equal(resultado.ocorrido_em, null);
    const comNota = normalizarOperacao(entrada({ origem_tipo: 'NOTA_FISCAL', origem_referencia: '000123', ocorrido_em: '2026-11-29T10:00:00-03:00' }));
    assert.equal(comNota.origem_referencia, '000123');
    assert.equal(comNota.ocorrido_em, '2026-11-29T13:00:00.000Z');
});

test('valida sinal, identidade, motivo, origem e operação de estorno futura', () => {
    assert.throws(() => normalizarOperacao(entrada({ itens: [{ item_estoque_id: 1, quantidade: '-1' }] })), EstoqueErro);
    assert.throws(() => normalizarOperacao(entrada({ tipo: 'AJUSTE' })), EstoqueErro);
    assert.throws(() => normalizarOperacao(entrada({ usuario_id: null })), EstoqueErro);
    assert.throws(() => normalizarOperacao(entrada({ origem_referencia: '0001' })), EstoqueErro);
    assert.throws(() => normalizarOperacao(entrada({ tipo: 'ESTORNO' })), EstoqueErro);
    assert.throws(() => normalizarOperacao(entrada({ chave_idempotencia: ' ' })), EstoqueErro);
    assert.throws(() => normalizarOperacao(entrada({ tipo: 'AJUSTE', motivo: 'Inventário', itens: [{ item_estoque_id: 1, quantidade: '1' }, { item_estoque_id: 1, quantidade: '-1' }] })), EstoqueErro);
});

test('baixas automáticas exigem referência e aceitam autor nulo somente para QR', () => {
    const dados = { tipo: 'PEDIDO_QR', usuario_id: null, origem_tipo: 'PEDIDO', origem_referencia: '123', itens: [{ item_estoque_id: 1, quantidade: '-2' }] };
    assert.equal(normalizarOperacao(entrada(dados)).usuario_id, null);
    assert.throws(() => normalizarOperacao(entrada({ ...dados, tipo: 'PEDIDO_COMANDA' })), EstoqueErro);
    assert.throws(() => normalizarOperacao(entrada({ ...dados, origem_referencia: null })), EstoqueErro);
});
