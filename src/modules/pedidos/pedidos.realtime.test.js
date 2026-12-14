import test from 'node:test';
import assert from 'node:assert/strict';
import { emitirPedidoConfirmado } from './pedidos.realtime.js';

test('emite um pedido em lote somente depois do commit e uma vez por pedido', () => {
    const ordem = [];
    const eventos = [];
    const resultado = {
        pedido_id: 90,
        repetido: false,
        comanda: { id: 7 },
        ator: { nome: 'Garçom' }
    };

    ordem.push('commit');
    emitirPedidoConfirmado(resultado, (sala, evento, payload) => {
        ordem.push(evento);
        eventos.push({ sala, evento, payload });
    });

    assert.equal(ordem[0], 'commit');
    assert.deepEqual(eventos.filter(({ evento }) => evento === 'novo_pedido_cozinha'), [{
        sala: 'cozinha',
        evento: 'novo_pedido_cozinha',
        payload: { pedido_id: 90, comanda_id: 7, solicitante_nome: 'Garçom' }
    }]);
    assert.deepEqual(eventos.filter(({ evento }) => evento === 'mesas_lista_atualizada'), [{
        sala: 'mesas', evento: 'mesas_lista_atualizada', payload: {}
    }]);
    assert.deepEqual(eventos.map(({ evento }) => evento), [
        'novo_pedido_cozinha', 'comanda_atualizada', 'comandas_lista_atualizada', 'mesas_lista_atualizada'
    ]);
});

test('registra falha síncrona do Socket.IO e continua os demais eventos confirmados', () => {
    const avisos = [];
    const tentativas = [];
    assert.doesNotThrow(() => emitirPedidoConfirmado({
        pedido_id: 90,
        repetido: false,
        comanda: { id: 7 }
    }, (_sala, evento) => {
        tentativas.push(evento);
        if (evento === 'novo_pedido_cozinha') throw new Error('socket indisponível');
    }, {
        logger: { warn: (...args) => avisos.push(args) }
    }));

    assert.deepEqual(tentativas, [
        'novo_pedido_cozinha', 'comanda_atualizada', 'comandas_lista_atualizada', 'mesas_lista_atualizada'
    ]);
    assert.deepEqual(avisos, [[
        'Falha ao emitir evento Socket.IO "novo_pedido_cozinha" na sala "cozinha":',
        'socket indisponível'
    ]]);
});

test('não repete eventos em replay', () => {
    let emissoes = 0;
    emitirPedidoConfirmado({ pedido_id: 90, repetido: true, comanda: { id: 7 } }, () => { emissoes += 1; });
    assert.equal(emissoes, 0);
});

async function semRejeicaoNaoTratada(emitir) {
    const rejeicoes = [];
    const avisos = [];
    const capturar = erro => rejeicoes.push(erro.message);
    process.prependListener('unhandledRejection', capturar);
    try {
        emitirPedidoConfirmado(
            { pedido_id: 90, repetido: false, comanda: { id: 7 } },
            emitir,
            { logger: { warn: (...args) => avisos.push(args) } }
        );
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual(rejeicoes, []);
        assert.equal(avisos.length, 4);
        assert.deepEqual(avisos[0], [
            'Falha ao emitir evento Socket.IO "novo_pedido_cozinha" na sala "cozinha":',
            'socket administrativo indisponível'
        ]);
    } finally {
        process.removeListener('unhandledRejection', capturar);
    }
}

test('borda administrativa absorve rejeição assíncrona do Socket.IO', async () => {
    await semRejeicaoNaoTratada(async () => { throw new Error('socket administrativo indisponível'); });
});

test('borda pública absorve rejeição assíncrona do Socket.IO', async () => {
    const avisos = [];
    const rejeicoes = [];
    const capturar = erro => rejeicoes.push(erro.message);
    process.prependListener('unhandledRejection', capturar);
    try {
        emitirPedidoConfirmado({ pedido_id: 90, repetido: false, comanda: { id: 7 } }, async () => {
            throw new Error('socket público indisponível');
        }, {
            publico: { sala: 'publico:mesa:2' },
            logger: { warn: (...args) => avisos.push(args) }
        });
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual(rejeicoes, []);
        assert.equal(avisos.length, 5);
        assert.equal(avisos.at(-1)[1], 'socket público indisponível');
    } finally {
        process.removeListener('unhandledRejection', capturar);
    }
});
