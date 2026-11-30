import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

globalThis.__comandasRound1Eventos = [];
globalThis.__comandasRound1Connection = {
    transaction: async () => globalThis.__comandasRound1Banco.trx
};
globalThis.__comandasRound1Notificacoes = {
    async notificarContaSolicitada(comanda) {
        globalThis.__comandasRound1Eventos.push({ tipo: 'criar', comanda, commits: globalThis.__comandasRound1Banco.commits });
    },
    async resolverContaSolicitada(comandaId) {
        globalThis.__comandasRound1Eventos.push({ tipo: 'resolver', comandaId, commits: globalThis.__comandasRound1Banco.commits });
    }
};

const hooks = registerHooks({
    load(url, context, nextLoad) {
        if (url.endsWith('/database/connection.js')) {
            return { format: 'module', shortCircuit: true, source: 'export default globalThis.__comandasRound1Connection;' };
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
                source: `export default globalThis.__comandasRound1Notificacoes;
export async function executarNotificacaoPosCommit(callback) { try { await callback(); } catch {} }`
            };
        }
        return nextLoad(url, context);
    }
});
const { default: service } = await import('./comandas.service.js?round1');
hooks.deregister();

function criarBanco({ status = 'Aguardando Pagamento' } = {}) {
    const estado = { commits: 0, rollbacks: 0 };
    const comanda = { id: 7, mesa_id: 2, caixa_id: 1, status, valor_total: 30 };
    const trx = tabela => {
        const query = {};
        for (const metodo of ['where', 'whereNull', 'whereIn', 'whereRaw', 'forUpdate']) query[metodo] = () => query;
        query.first = async () => {
            if (tabela === 'comandas') return comanda;
            if (tabela === 'caixas') return { id: 1, status: 'Aberto' };
            if (tabela === 'metodos_pagamento') return { nome: 'Dinheiro' };
            if (tabela === 'caixas_movimentacoes') return null;
            return null;
        };
        query.update = dados => {
            query.returning = async () => [{ ...comanda, ...dados }];
            return query;
        };
        query.insert = () => query;
        return query;
    };
    trx.fn = { now: () => 'agora' };
    trx.commit = async () => { estado.commits += 1; };
    trx.rollback = async () => { estado.rollbacks += 1; };
    return { estado, trx };
}

function preparar(banco) {
    globalThis.__comandasRound1Banco = banco.estado;
    globalThis.__comandasRound1Banco.trx = banco.trx;
    globalThis.__comandasRound1Eventos = [];
}

test('solicitarPagamento cria Conta solicitada somente após commit', async () => {
    const banco = criarBanco({ status: 'Aberta' });
    preparar(banco);

    const resultado = await service.solicitarPagamento(7);

    assert.equal(resultado.status, 'Aguardando Pagamento');
    assert.deepEqual(globalThis.__comandasRound1Eventos, [{
        tipo: 'criar', comanda: { id: 7, mesa_id: 2 }, commits: 1
    }]);
});

for (const [metodo, entrada] of [
    ['fechar', [7, { metodo_pagamento: 'Dinheiro' }]],
    ['cancelar', [7]]
]) {
    test(`${metodo} resolve Conta solicitada somente após commit`, async () => {
        const banco = criarBanco();
        preparar(banco);

        await service[metodo](...entrada);

        assert.deepEqual(globalThis.__comandasRound1Eventos, [{
            tipo: 'resolver', comandaId: 7, commits: 1
        }]);
        assert.equal(banco.estado.rollbacks, 0);
    });
}

test('falha na resolução da Central não desfaz pagamento confirmado', async () => {
    const banco = criarBanco();
    preparar(banco);
    let chamadas = 0;
    globalThis.__comandasRound1Notificacoes.resolverContaSolicitada = async () => {
        chamadas += 1;
        throw new Error('Central indisponível');
    };

    const resultado = await service.fechar(7, { metodo_pagamento: 'Dinheiro' });

    assert.equal(resultado.status, 'Paga');
    assert.equal(chamadas, 1);
    assert.equal(banco.estado.commits, 1);
    assert.equal(banco.estado.rollbacks, 0);
});
