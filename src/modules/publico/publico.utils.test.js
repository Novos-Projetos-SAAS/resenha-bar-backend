import test from 'node:test';
import assert from 'node:assert/strict';

const modulo = await import('./publico.utils.js').catch(() => ({}));
const {
    hashToken,
    validarNomePublico,
    validarItensPedido,
    validarIdempotencyKey,
    agruparStatusPedido
} = modulo;

test('expõe os utilitários esperados do fluxo público', () => {
    assert.equal(typeof hashToken, 'function');
    assert.equal(typeof validarNomePublico, 'function');
    assert.equal(typeof validarItensPedido, 'function');
    assert.equal(typeof validarIdempotencyKey, 'function');
    assert.equal(typeof agruparStatusPedido, 'function');
});

test('hashToken gera SHA-256 determinístico sem persistir o token original', () => {
    const token = 'sessao-exemplo-123';
    const hash1 = hashToken(token);
    const hash2 = hashToken(token);

    assert.equal(hash1, hash2);
    assert.equal(hash1.length, 64);
    assert.notEqual(hash1, token);
});

test('validarNomePublico normaliza espaços e aceita nome entre 2 e 80 caracteres', () => {
    assert.equal(validarNomePublico('  Maria   Silva  '), 'Maria Silva');
    assert.throws(() => validarNomePublico('A'), /nome/i);
    assert.throws(() => validarNomePublico('x'.repeat(81)), /nome/i);
});

test('validarItensPedido normaliza quantidade e observação', () => {
    const itens = validarItensPedido([
        { produto_id: 10, quantidade: 2, observacao: '  sem cebola  ' },
        { produto_id: '11', quantidade: '1', observacao: '' }
    ]);

    assert.deepEqual(itens, [
        { produto_id: 10, quantidade: 2, observacao: 'sem cebola' },
        { produto_id: 11, quantidade: 1, observacao: null }
    ]);
});

test('validarItensPedido rejeita carrinho vazio, IDs inválidos e quantidades fora do limite', () => {
    assert.throws(() => validarItensPedido([]), /item/i);
    assert.throws(() => validarItensPedido([{ produto_id: 0, quantidade: 1 }]), /produto/i);
    assert.throws(() => validarItensPedido([{ produto_id: 1, quantidade: 0 }]), /quantidade/i);
    assert.throws(() => validarItensPedido([{ produto_id: 1, quantidade: 51 }]), /quantidade/i);
});

test('validarIdempotencyKey normaliza e limita a chave do pedido', () => {
    assert.equal(validarIdempotencyKey('  12345678-abcd  '), '12345678-abcd');
    assert.throws(() => validarIdempotencyKey('curta'), /idempot/i);
    assert.throws(() => validarIdempotencyKey('x'.repeat(81)), /idempot/i);
});

test('validação pública também informa qual linha do lote está inválida', () => {
    assert.throws(() => validarItensPedido([{ produto_id: 10, quantidade: 0 }]), error => {
        assert.equal(error.detalhes[0].indice, 0);
        assert.equal(error.detalhes[0].produto_id, 10);
        return true;
    });
});

test('agruparStatusPedido retorna o estágio operacional consolidado sem antecipar Pronto', () => {
    assert.equal(agruparStatusPedido(['Pendente', 'Pendente']), 'Pendente');
    assert.equal(agruparStatusPedido(['Preparando', 'Pendente']), 'Preparando');
    assert.equal(agruparStatusPedido(['Pronto', 'Preparando']), 'Preparando');
    assert.equal(agruparStatusPedido(['Pronto', 'Pronto']), 'Pronto');
    assert.equal(agruparStatusPedido(['Entregue', 'Pronto']), 'Pronto');
    assert.equal(agruparStatusPedido(['Entregue', 'Entregue']), 'Entregue');
    assert.equal(agruparStatusPedido([]), 'Pendente');
});
