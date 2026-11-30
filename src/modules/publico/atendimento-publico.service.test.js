import test from 'node:test';
import assert from 'node:assert/strict';

const modulo = await import('./atendimento-publico.service.js').catch(() => ({}));
const { avaliarAtendimentoPublico } = modulo;

test('loja aberta com caixa fechado não aceita pedidos', () => {
    assert.equal(typeof avaliarAtendimentoPublico, 'function');
    assert.deepEqual(avaliarAtendimentoPublico(true, false), {
        aceitando_pedidos: false,
        motivo: 'CAIXA_FECHADO',
        mensagem: 'O local está aberto, mas ainda não está recebendo pedidos.'
    });
});

test('loja e caixa abertos aceitam pedidos', () => {
    assert.deepEqual(avaliarAtendimentoPublico(true, true), {
        aceitando_pedidos: true,
        motivo: null,
        mensagem: null
    });
});

test('loja fechada continua indisponível mesmo com caixa aberto', () => {
    assert.deepEqual(avaliarAtendimentoPublico(false, true), {
        aceitando_pedidos: false,
        motivo: 'LOJA_FECHADA',
        mensagem: 'O estabelecimento está fechado no momento.'
    });
});
