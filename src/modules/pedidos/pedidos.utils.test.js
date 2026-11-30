import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizarItensPedido, validarIdempotencyKey, calcularRequestHash } from './pedidos.utils.js';

test('normaliza IDs, quantidades e observações preservando linhas repetidas', () => {
    assert.deepEqual(normalizarItensPedido([
        { produto_id: '10', quantidade: '2', observacao: '  Sem cebola  ', preco_unitario: 1 },
        { produto_id: 10, quantidade: 50 }
    ]), [
        { produto_id: 10, quantidade: 2, observacao: 'Sem cebola' },
        { produto_id: 10, quantidade: 50, observacao: null }
    ]);
    assert.equal(normalizarItensPedido(Array.from({ length: 50 }, () => ({ produto_id: 1, quantidade: 1 }))).length, 50);
});

test('rejeita lote ausente, vazio e acima de 50 linhas', () => {
    for (const itens of [undefined, {}, [], Array(51).fill({ produto_id: 1, quantidade: 1 })]) {
        assert.throws(() => normalizarItensPedido(itens), { statusCode: 400 });
    }
});

test('erros de linha expõem índice, produto e mensagem', () => {
    for (const item of [
        { produto_id: 0, quantidade: 1 },
        { produto_id: 'abc', quantidade: 1 },
        ...[0, 51, 1.5, 'abc'].map(quantidade => ({ produto_id: 10, quantidade })),
        { produto_id: 10, quantidade: 1, observacao: 'x'.repeat(256) },
        null
    ]) {
        assert.throws(() => normalizarItensPedido([{ produto_id: 1, quantidade: 1 }, item]), error => {
            assert.equal(error.statusCode, 400);
            assert.equal(error.detalhes.length, 1);
            assert.equal(error.detalhes[0].indice, 1);
            assert.equal(error.detalhes[0].produto_id, item?.produto_id ?? null);
            assert.equal(typeof error.detalhes[0].mensagem, 'string');
            return true;
        });
    }
});

test('chave de idempotência é normalizada e limitada a 8–80 caracteres', () => {
    assert.equal(validarIdempotencyKey('  12345678  '), '12345678');
    assert.equal(validarIdempotencyKey('x'.repeat(80)).length, 80);
    for (const chave of [undefined, 12345678, 'curta', 'x'.repeat(81)]) {
        assert.throws(() => validarIdempotencyKey(chave), { statusCode: 400 });
    }
});

test('hash SHA-256 é determinístico após normalização e distingue comanda e conteúdo', () => {
    const entrada = { comanda_id: 7, itens: [{ produto_id: 10, quantidade: 2, observacao: 'Sem cebola' }] };
    const hash = calcularRequestHash(entrada);
    assert.match(hash, /^[a-f0-9]{64}$/);
    assert.equal(hash, calcularRequestHash({ comanda_id: '7', itens: [{ produto_id: '10', quantidade: '2', observacao: ' Sem cebola ' }] }));
    assert.notEqual(hash, calcularRequestHash({ ...entrada, comanda_id: 8 }));
    assert.notEqual(hash, calcularRequestHash({ ...entrada, itens: [{ produto_id: 10, quantidade: 3 }] }));
});
