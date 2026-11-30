import assert from 'node:assert/strict';
import test from 'node:test';
import verificarToken from '../../middlewares/auth.middleware.js';
import notificacoesController from './notificacoes.controller.js';
import rotasNotificacoes from './notificacoes.routes.js';

const ROTAS_ESPERADAS = [
    ['get', '/', 'listar'],
    ['get', '/resumo', 'resumo'],
    ['patch', '/lidas', 'marcarTodasLidas'],
    ['get', '/preferencias', 'obterPreferencias'],
    ['put', '/preferencias', 'salvarPreferencias'],
    ['patch', '/:id/lida', 'marcarLida']
];

test('rotas da central registram token antes dos handlers esperados', () => {
    assert.equal(rotasNotificacoes.stack[0].handle, verificarToken);

    const camadasDeRota = rotasNotificacoes.stack.filter(camada => camada.route);
    assert.equal(camadasDeRota.length, ROTAS_ESPERADAS.length);

    for (const [metodo, caminho, handler] of ROTAS_ESPERADAS) {
        const camada = camadasDeRota.find(candidata => (
            candidata.route.path === caminho && candidata.route.methods[metodo]
        ));

        assert.ok(camada, `${metodo.toUpperCase()} ${caminho} deve estar registrada`);
        assert.equal(camada.route.stack[0].handle, notificacoesController[handler]);
    }
});
