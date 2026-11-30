import test from 'node:test';
import assert from 'node:assert/strict';
import { criarNotificacoesRealtime } from './notificacoes.realtime.js';

test('nova notificação é emitida somente aos destinatários materializados', async () => {
    const emits = [];
    const realtime = criarNotificacoesRealtime({
        emitir: (sala, evento, payload) => emits.push({ sala, evento, payload })
    });

    await realtime.emitirNova({ id: 1, destinatarios: [4, 8] });

    assert.deepEqual(emits.map(x => x.sala), ['usuario:4', 'usuario:8']);
    assert.ok(emits.every(x => x.evento === 'notificacao_nova'));
});

test('leitura e preferências são sincronizadas apenas na sala do usuário', async () => {
    const emits = [];
    const realtime = criarNotificacoesRealtime({
        emitir: (sala, evento, payload) => emits.push({ sala, evento, payload })
    });

    await realtime.emitirLeitura(4, { notificacao_id: 1, lida_em: 'agora' });
    await realtime.emitirPreferencias(4, { mostrar_badge: false });

    assert.deepEqual(emits, [
        {
            sala: 'usuario:4',
            evento: 'notificacao_lida',
            payload: { notificacao_id: 1, lida_em: 'agora' }
        },
        {
            sala: 'usuario:4',
            evento: 'notificacoes_preferencias_atualizadas',
            payload: { mostrar_badge: false }
        }
    ]);
});

test('resolução é emitida para todos os destinatários materializados', async () => {
    const emits = [];
    const realtime = criarNotificacoesRealtime({
        emitir: (sala, evento, payload) => emits.push({ sala, evento, payload })
    });
    const notificacao = { id: 1, destinatarios: [4, 8], resolvida_em: 'agora' };

    await realtime.emitirResolucao(notificacao);

    assert.deepEqual(emits, [
        { sala: 'usuario:4', evento: 'notificacao_resolvida', payload: notificacao },
        { sala: 'usuario:8', evento: 'notificacao_resolvida', payload: notificacao }
    ]);
});

test('falha de emissão é registrada sem rejeitar a ação persistida', async () => {
    const avisos = [];
    const realtime = criarNotificacoesRealtime({
        emitir: async () => { throw new Error('socket indisponível'); },
        logger: { warn: (...args) => avisos.push(args) }
    });

    await assert.doesNotReject(() => realtime.emitirNova({ id: 1, destinatarios: [4] }));
    assert.deepEqual(avisos, [[
        'Falha ao emitir notificação Socket.IO "notificacao_nova" na sala "usuario:4":',
        'socket indisponível'
    ]]);
});
