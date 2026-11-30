import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

globalThis.__itensRound1Eventos = [];
globalThis.__itensRound1Connection = {
    transaction: async () => globalThis.__itensRound1Banco.trx
};
globalThis.__itensRound1Notificacoes = {
    async avaliarPedidoAposMudanca(pedidoId) {
        globalThis.__itensRound1Eventos.push({ pedidoId, commits: globalThis.__itensRound1Banco.commits });
    }
};

const hooks = registerHooks({
    load(url, context, nextLoad) {
        if (url.endsWith('/database/connection.js')) {
            return { format: 'module', shortCircuit: true, source: 'export default globalThis.__itensRound1Connection;' };
        }
        if (url.endsWith('/socket.js')) {
            return { format: 'module', shortCircuit: true, source: 'export function getIO() { return { to: () => ({ emit() {} }) }; }' };
        }
        if (url.endsWith('/realtime/rooms.js')) {
            return { format: 'module', shortCircuit: true, source: 'export function salaPublicaMesa(id) { return `publico:${id}`; }' };
        }
        if (url.endsWith('/notificacoes/notificacoes.service.js')) {
            return {
                format: 'module',
                shortCircuit: true,
                source: `export default globalThis.__itensRound1Notificacoes;
export async function executarNotificacaoPosCommit(callback) { try { await callback(); } catch {} }`
            };
        }
        return nextLoad(url, context);
    }
});
const { default: service } = await import('./itens-comanda.service.js?round1');
hooks.deregister();

function criarBanco({ item = { id: 9, comanda_id: 4, pedido_id: 55, status_pedido: 'Pendente' } } = {}) {
    const estado = { commits: 0, rollbacks: 0 };
    const comanda = { id: 4, mesa_id: 2, status: 'Aberta', valor_total: 10 };
    const produto = { id: 3, nome: 'Café', preco: 5 };
    const novoItem = { id: 10, produto_id: 3, comanda_id: 4, pedido_id: null, quantidade: 1, observacao: null };
    const trx = tabela => {
        if (tabela === 'produtos_estoque as pe') {
            const q = {};
            for (const metodo of ['join','whereIn','select','orderBy']) q[metodo] = () => q;
            q.then = (resolve,reject) => Promise.resolve([]).then(resolve,reject);
            return q;
        }
        let selecionou = false;
        const query = {};
        for (const metodo of ['where', 'whereNull', 'forUpdate']) query[metodo] = () => query;
        query.select = () => { selecionou = true; return query; };
        query.first = async () => {
            if (tabela === 'itens_comanda' && selecionou) return { total: 5 };
            if (tabela === 'itens_comanda') return item;
            if (tabela === 'comandas') return comanda;
            if (tabela === 'produtos') return produto;
            return null;
        };
        query.insert = () => {
            query.returning = async () => [novoItem];
            return query;
        };
        query.update = dados => {
            query.returning = async () => [{ ...item, ...dados }];
            return query;
        };
        return query;
    };
    trx.fn = { now: () => 'agora' };
    trx.raw = () => 'total';
    trx.commit = async () => { estado.commits += 1; };
    trx.rollback = async () => { estado.rollbacks += 1; };
    return { ...estado, trx, estado };
}

function preparar(banco) {
    globalThis.__itensRound1Banco = banco.estado;
    globalThis.__itensRound1Banco.trx = banco.trx;
    globalThis.__itensRound1Eventos = [];
}

test('adicionarItem não falha depois do commit por uma variável de atualização inexistente', async () => {
    const banco = criarBanco();
    preparar(banco);

    const item = await service.adicionarItem({ comanda_id: 4, produto_id: 3, quantidade: 1 }, { usuarioId: 8 });

    assert.equal(item.id, 10);
    assert.equal(banco.estado.commits, 1);
    assert.equal(banco.estado.rollbacks, 0);
});

test('atualizarStatus reavalia pedido somente depois do commit', async () => {
    const banco = criarBanco({ item: { id: 9, comanda_id: 4, pedido_id: 55, status_pedido: 'Pendente' } });
    preparar(banco);

    await service.atualizarStatus(9, { status_pedido: 'Preparando' });

    assert.deepEqual(globalThis.__itensRound1Eventos, [{ pedidoId: 55, commits: 1 }]);
});

test('atualizarStatus confirmado tolera falha da Central', async () => {
    const banco = criarBanco();
    preparar(banco);
    let chamadas = 0;
    globalThis.__itensRound1Notificacoes.avaliarPedidoAposMudanca = async () => {
        chamadas += 1;
        throw new Error('Central indisponível');
    };

    const resultado = await service.atualizarStatus(9, { status_pedido: 'Preparando' });

    assert.equal(resultado.status_pedido, 'Preparando');
    assert.equal(chamadas, 1);
    assert.equal(banco.estado.commits, 1);
    assert.equal(banco.estado.rollbacks, 0);
});

test('removerItem reavalia somente itens vinculados a pedido', async () => {
    const bancoComPedido = criarBanco({ item: { id: 9, comanda_id: 4, pedido_id: 55, status_pedido: 'Pendente' } });
    preparar(bancoComPedido);
    globalThis.__itensRound1Notificacoes.avaliarPedidoAposMudanca = async pedidoId => {
        globalThis.__itensRound1Eventos.push({ pedidoId, commits: globalThis.__itensRound1Banco.commits });
    };
    await service.removerItem(9);
    assert.deepEqual(globalThis.__itensRound1Eventos, [{ pedidoId: 55, commits: 1 }]);

    const bancoSemPedido = criarBanco({ item: { id: 9, comanda_id: 4, pedido_id: null, status_pedido: 'Pendente' } });
    preparar(bancoSemPedido);
    await service.removerItem(9);
    assert.deepEqual(globalThis.__itensRound1Eventos, []);
});
