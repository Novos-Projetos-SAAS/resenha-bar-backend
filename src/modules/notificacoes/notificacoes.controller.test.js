import assert from 'node:assert/strict';
import test from 'node:test';
import { criarNotificacoesController } from './notificacoes.controller.js';

function criarResposta() {
    return {
        statusCode: 200,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        }
    };
}

test('listar usa somente o usuário autenticado e retorna histórico paginado', async () => {
    let chamada;
    const controller = criarNotificacoesController({
        listarDoUsuario: async (usuarioId, filtros) => {
            chamada = { usuarioId, filtros };
            return { notificacoes: [{ id: 3 }], paginacao: { pagina_atual: 2 } };
        }
    });
    const res = criarResposta();

    await controller.listar({ usuario: { id: '8' }, query: { usuario_id: '999', estado: 'nao_lidas', pagina: '2' } }, res, assert.fail);

    assert.deepEqual(chamada, { usuarioId: 8, filtros: { estado: 'nao_lidas', pagina: '2' } });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { notificacoes: [{ id: 3 }], paginacao: { pagina_atual: 2 } });
});

test('resumo usa somente o usuário autenticado', async () => {
    let usuarioCapturado;
    const controller = criarNotificacoesController({
        obterResumo: async usuarioId => {
            usuarioCapturado = usuarioId;
            return { nao_lidas_pendentes: 4 };
        }
    });
    const res = criarResposta();

    await controller.resumo({ usuario: { id: '7' } }, res, assert.fail);

    assert.equal(usuarioCapturado, 7);
    assert.deepEqual(res.body, { nao_lidas_pendentes: 4 });
});

test('marcarLida usa o usuário autenticado e o id da rota', async () => {
    let chamada;
    const controller = criarNotificacoesController({
        marcarLida: async (usuarioId, notificacaoId) => {
            chamada = { usuarioId, notificacaoId };
            return { notificacao_id: notificacaoId, lida_em: '2026-09-09T12:00:00.000Z' };
        }
    });
    const res = criarResposta();

    await controller.marcarLida({ usuario: { id: 4 }, params: { id: '12' } }, res, assert.fail);

    assert.deepEqual(chamada, { usuarioId: 4, notificacaoId: 12 });
    assert.deepEqual(res.body, { notificacao: { notificacao_id: 12, lida_em: '2026-09-09T12:00:00.000Z' } });
});

test('marcarTodasLidas usa somente o usuário autenticado', async () => {
    let usuarioCapturado;
    const controller = criarNotificacoesController({
        marcarTodasLidas: async usuarioId => {
            usuarioCapturado = usuarioId;
            return 3;
        }
    });
    const res = criarResposta();

    await controller.marcarTodasLidas({ usuario: { id: '4' } }, res, assert.fail);

    assert.equal(usuarioCapturado, 4);
    assert.deepEqual(res.body, { atualizadas: 3 });
});

test('obterPreferencias usa somente o usuário autenticado', async () => {
    let usuarioCapturado;
    const controller = criarNotificacoesController({
        obterPreferencias: async usuarioId => {
            usuarioCapturado = usuarioId;
            return { mostrar_badge: false };
        }
    });
    const res = criarResposta();

    await controller.obterPreferencias({ usuario: { id: '4' } }, res, assert.fail);

    assert.equal(usuarioCapturado, 4);
    assert.deepEqual(res.body, { preferencias: { mostrar_badge: false } });
});

test('salvarPreferencias usa corpo e usuário autenticado, ignorando usuario_id enviado', async () => {
    let chamada;
    const controller = criarNotificacoesController({
        salvarPreferencias: async (usuarioId, preferencias) => {
            chamada = { usuarioId, preferencias };
            return { mostrar_toast: false };
        }
    });
    const res = criarResposta();

    await controller.salvarPreferencias({
        usuario: { id: '11' },
        body: { usuario_id: 999, mostrar_toast: false }
    }, res, assert.fail);

    assert.deepEqual(chamada, { usuarioId: 11, preferencias: { mostrar_toast: false } });
    assert.deepEqual(res.body, { preferencias: { mostrar_toast: false } });
});

test('encaminha ao error handler uma falha do serviço', async () => {
    const erro = new Error('falha esperada');
    const controller = criarNotificacoesController({
        obterResumo: async () => { throw erro; }
    });
    const res = criarResposta();
    let erroCapturado;

    await controller.resumo({ usuario: { id: 4 } }, res, error => { erroCapturado = error; });

    assert.equal(erroCapturado, erro);
    assert.equal(res.body, null);
});
