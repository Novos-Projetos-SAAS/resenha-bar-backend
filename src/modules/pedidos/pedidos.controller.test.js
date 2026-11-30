import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { criarPedidosController } from './pedidos.controller.js';
import { PedidosService } from './pedidos.service.js';

globalThis.__pedidosErrorHandlerConnection = () => ({ insert: async () => {} });
const hooks = registerHooks({
    load(url, context, nextLoad) {
        if (url.endsWith('/database/connection.js')) {
            return { format: 'module', shortCircuit: true, source: 'export default globalThis.__pedidosErrorHandlerConnection;' };
        }
        return nextLoad(url, context);
    }
});
const { default: errorHandler } = await import('../../middlewares/errorHandler.js');
hooks.deregister();

function respostaFalsa() {
    const resposta = { codigo: null, corpo: null };
    resposta.status = codigo => {
        resposta.codigo = codigo;
        return { json: corpo => { resposta.corpo = corpo; return resposta; } };
    };
    return resposta;
}

test('controller administrativo responde 201 para pedido novo e usa somente o usuário autenticado', async () => {
    const chamadas = [];
    const service = {
        async criarAdmin(usuarioId, body, contexto) {
            chamadas.push({ usuarioId, body, contexto });
            return { pedido_id: 90, repetido: false, itens: [{ id: 100 }], total_pedido: 29, valor_total_comanda: 34 };
        }
    };
    const controller = criarPedidosController(service);
    const req = {
        usuario: { id: 8 },
        body: { comanda_id: 7, idempotency_key: 'pedido-controller-1', itens: [{ produto_id: 10, quantidade: 2 }], usuario_id: 999 },
        contexto: { reqUrl: '/api/pedidos/admin' }
    };
    const res = respostaFalsa();

    await controller.criarAdmin(req, res, assert.fail);

    assert.deepEqual(chamadas, [{ usuarioId: 8, body: req.body, contexto: req.contexto }]);
    assert.equal(res.codigo, 201);
    assert.deepEqual(res.corpo, {
        status: 'success',
        data: { pedido_id: 90, repetido: false, itens: [{ id: 100 }], total_pedido: 29, valor_total_comanda: 34 }
    });
});

test('controller administrativo responde 200 para replay', async () => {
    const controller = criarPedidosController({
        async criarAdmin() { return { pedido_id: 90, repetido: true, itens: [], total_pedido: 29, valor_total_comanda: 34 }; }
    });
    const res = respostaFalsa();

    await controller.criarAdmin({ usuario: { id: 8 }, body: {}, contexto: {} }, res, assert.fail);

    assert.equal(res.codigo, 200);
    assert.equal(res.corpo.data.repetido, true);
    assert.equal(res.corpo.data.pedido_id, 90);
});

test('controller administrativo encaminha falha ao error handler', async () => {
    const erro = new Error('lote inválido');
    const controller = criarPedidosController({
        async criarAdmin() { throw erro; }
    });
    const res = respostaFalsa();
    let recebido;

    await controller.criarAdmin({ usuario: { id: 8 }, body: {}, contexto: {} }, res, error => { recebido = error; });

    assert.equal(recebido, erro);
    assert.equal(res.codigo, null);
});

test('error handler expõe detalhes úteis de validação de linha', async t => {
    t.mock.method(console, 'error', () => {});
    const erro = new Error('Produto inválido no pedido.');
    erro.statusCode = 400;
    erro.detalhes = [{ indice: 1, produto_id: 22, mensagem: 'Produto inválido no pedido.' }];
    const res = respostaFalsa();

    await errorHandler(erro, { method: 'POST', originalUrl: '/api/pedidos/admin', body: {}, params: {}, query: {} }, res, () => {});

    assert.equal(res.codigo, 400);
    assert.deepEqual(res.corpo.details, [{ indice: 1, produto_id: 22, mensagem: 'Produto inválido no pedido.' }]);
});

test('rota de controller mapeia comanda malformada para HTTP 400 sem abrir transação', async t => {
    t.mock.method(console, 'error', () => {});
    let transacoes = 0;
    const service = new PedidosService({
        connection: {
            async transaction() {
                transacoes += 1;
                throw new Error('não deveria abrir transação');
            }
        }
    });
    const controller = criarPedidosController(service);
    const req = {
        usuario: { id: 8 },
        body: {
            comanda_id: 'abc',
            idempotency_key: 'pedido-controller-comanda-invalida',
            itens: [{ produto_id: 10, quantidade: 1 }]
        },
        contexto: {},
        method: 'POST',
        originalUrl: '/api/pedidos/admin',
        params: {},
        query: {}
    };
    const res = respostaFalsa();

    await controller.criarAdmin(req, res, error => errorHandler(error, req, res, () => {}));

    assert.equal(res.codigo, 400);
    assert.equal(res.corpo.message, 'Comanda inválida.');
    assert.equal(transacoes, 0);
});
