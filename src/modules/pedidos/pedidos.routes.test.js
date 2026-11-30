import assert from 'node:assert/strict';
import { once } from 'node:events';
import { registerHooks } from 'node:module';
import test from 'node:test';
import express from 'express';

globalThis.__pedidosRouteOrder = [];

const hooks = registerHooks({
    load(url, context, nextLoad) {
        if (url.endsWith('/middlewares/auth.middleware.js')) {
            return {
                format: 'module',
                shortCircuit: true,
                source: `export default function verificarToken(req, _res, next) {
                    globalThis.__pedidosRouteOrder.push('token');
                    req.usuario = { id: 8 };
                    next();
                }`
            };
        }
        if (url.endsWith('/middlewares/checkPermission.js')) {
            return {
                format: 'module',
                shortCircuit: true,
                source: `export default function checkPermission(permissao) {
                    if (permissao !== 'itens_comanda.adicionar') throw new Error('permissão incorreta');
                    return function verificarPermissao(_req, _res, next) {
                        globalThis.__pedidosRouteOrder.push('permissao');
                        next();
                    };
                }`
            };
        }
        if (url.endsWith('/middlewares/statusLoja.middleware.js')) {
            return {
                format: 'module',
                shortCircuit: true,
                source: `export default function verificarEstabelecimentoAberto(_req, _res, next) {
                    globalThis.__pedidosRouteOrder.push('loja-aberta');
                    next();
                }`
            };
        }
        if (url.endsWith('/modules/pedidos/pedidos.controller.js')) {
            return {
                format: 'module',
                shortCircuit: true,
                source: `export default {
                    criarAdmin(_req, res) {
                        globalThis.__pedidosRouteOrder.push('controller');
                        res.status(201).json({ status: 'success' });
                    }
                }`
            };
        }
        return nextLoad(url, context);
    }
});

const { default: rotasPedidos } = await import('./pedidos.routes.js');
hooks.deregister();

test('POST /api/pedidos/admin executa token, permissão, loja aberta e controller nessa ordem', async t => {
    globalThis.__pedidosRouteOrder = [];
    const app = express();
    app.use('/api/pedidos', rotasPedidos);
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
    }));

    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/api/pedidos/admin`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}'
    });

    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), { status: 'success' });
    assert.deepEqual(globalThis.__pedidosRouteOrder, [
        'token',
        'permissao',
        'loja-aberta',
        'controller'
    ]);
});
