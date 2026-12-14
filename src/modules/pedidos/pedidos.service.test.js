import test from 'node:test';
import assert from 'node:assert/strict';
import { PedidosService } from './pedidos.service.js';
import { PedidosRepository } from './pedidos.repository.js';
import { calcularRequestHash } from './pedidos.utils.js';
import pedidosCore from './pedidos.service.js';
import { registerHooks } from 'node:module';
import { hashToken } from '../publico/publico.utils.js';
import notificacoesService from '../notificacoes/notificacoes.service.js';

const publico = { tipo: 'publico', sessao_publica_id: 3, participante_id: 4, nome: 'Maria' };
const admin = { tipo: 'admin', usuario_id: 8, nome: 'João' };
const entrada = (ator = publico) => ({
    ator, comanda_id: 7, idempotency_key: 'pedido-1234',
    itens: [{ produto_id: 10, quantidade: 2, preco_unitario: 0.01 }, { produto_id: 11, quantidade: 1 }],
    contextoReq: { reqMethod: 'POST', reqUrl: '/pedidos', ip: '127.0.0.1' }
});

function ambiente({ produtos, status = 'Aberta', replay = null, falha, executor = {} } = {}) {
    const chamadas = [];
    const dados = { pedidos: [], itens: [], logs: [] };
    const comanda = { id: 7, mesa_id: 2, status, valor_total: '5.00', deletado_em: null };
    function registrar(nome, trx, args) {
        assert.equal(trx, executor, 'todas as consultas devem usar a transação recebida');
        chamadas.push({ nome, args });
        if (nome === falha) throw new Error('falha de persistência');
    }
    const repository = {
        async buscarReplay(trx, escopo, chave) { registrar('replay', trx, { escopo, chave }); return replay; },
        async bloquearComanda(trx, id) { registrar('lock', trx, id); return status === null ? null : comanda; },
        async listarProdutosDisponiveis(trx, ids) {
            registrar('produtos', trx, ids);
            return produtos ?? [{ id: 10, nome: 'X', preco: '12.50' }, { id: 11, nome: 'Suco', preco: '4.00' }];
        },
        async inserirPedido(trx, pedido) { registrar('pedido', trx, pedido); dados.pedidos.push({ id: 90, ...pedido }); return dados.pedidos[0]; },
        async inserirItens(trx, itens) { registrar('itens', trx, itens); dados.itens.push(...itens.map((item, index) => ({ id: index + 100, ...item }))); return dados.itens; },
        async baixarEstoque(trx, linhas, dados) { registrar('estoque', trx, {linhas,dados}); },
        async calcularTotalPedido(trx, id) { registrar('totalPedido', trx, id); return 29; },
        async recalcularTotalComanda(trx, id) { registrar('totalComanda', trx, id); return 34; },
        async registrarLog(trx, log) { registrar('log', trx, log); dados.logs.push(log); }
    };
    return { executor, chamadas, dados, repository, service: new PedidosService({ repository }) };
}

for (const ator of [publico, admin]) {
    test(`cria um pedido com N itens, preço atual e autoria ${ator.tipo}`, async () => {
        const a = ambiente();
        const resultado = await a.service.persistirNoContexto(a.executor, entrada(ator));
        assert.equal(a.dados.pedidos.length, 1);
        assert.equal(a.dados.pedidos[0].usuario_id, ator.tipo === 'admin' ? 8 : null);
        assert.equal(a.dados.pedidos[0].sessao_publica_id, ator.tipo === 'publico' ? 3 : null);
        assert.equal(a.dados.pedidos[0].participante_id, ator.tipo === 'publico' ? 4 : null);
        assert.match(a.dados.pedidos[0].request_hash, /^[a-f0-9]{64}$/);
        assert.deepEqual(a.dados.itens.map(i => [i.pedido_id, i.comanda_id, i.preco_unitario, i.origem, i.status_pedido]), [
            [90, 7, '12.50', ator.tipo === 'publico' ? 'Cliente' : 'Garçom', 'Pendente'],
            [90, 7, '4.00', ator.tipo === 'publico' ? 'Cliente' : 'Garçom', 'Pendente']
        ]);
        assert.deepEqual(a.chamadas[0].args, { escopo: ator.tipo === 'publico' ? { sessao_publica_id: 3 } : { usuario_id: 8 }, chave: 'pedido-1234' });
        assert.deepEqual(a.chamadas.map(c => c.nome), ['replay', 'lock', 'produtos', 'pedido', 'itens', 'estoque', 'totalPedido', 'totalComanda', 'log']);
        assert.equal(resultado.pedido_id, 90);
        assert.equal(resultado.repetido, false);
        assert.equal(resultado.total_pedido, 29);
        assert.equal(resultado.valor_total_comanda, 34);
        assert.equal(resultado.comanda.valor_total, 34);
        assert.equal(resultado.itens.length, 2);
        assert.deepEqual(resultado.ator, ator);
        assert.equal(a.dados.logs[0].usuario_id, ator.tipo === 'admin' ? 8 : null);
        assert.equal(JSON.parse(a.dados.logs[0].payload).dados.quantidade_itens, 2);
    });
}

test('produto ausente ou preço inválido invalida todo o lote antes de inserts', async () => {
    for (const produtos of [[{ id: 10, nome: 'X', preco: 12.5 }], [{ id: 10, nome: 'X', preco: 12.5 }, { id: 11, nome: 'Suco', preco: 'NaN' }]]) {
        const a = ambiente({ produtos });
        await assert.rejects(a.service.persistirNoContexto(a.executor, entrada()), error => {
            assert.equal(error.statusCode, 400);
            assert.equal(error.detalhes[0].indice, 1);
            assert.equal(error.detalhes[0].produto_id, 11);
            return true;
        });
        assert.deepEqual(a.dados, { pedidos: [], itens: [], logs: [] });
    }
});

test('comanda ausente ou não Aberta bloqueia inserts', async () => {
    for (const status of [null, 'Aguardando Pagamento', 'Paga', 'Cancelada']) {
        const a = ambiente({ status });
        await assert.rejects(a.service.persistirNoContexto(a.executor, entrada()), { statusCode: status === null ? 404 : 409 });
        assert.deepEqual(a.dados, { pedidos: [], itens: [], logs: [] });
        assert.equal(a.chamadas.some(c => c.nome === 'produtos'), false);
    }
});

for (const ator of [publico, admin]) {
    test(`replay ${ator.tipo} com hash igual retorna sem writes mesmo após fechamento`, async () => {
        const replay = { id: 90, request_hash: calcularRequestHash(entrada(ator)), comanda: { id: 7, status: 'Paga', valor_total: '34.00' }, itens: [{ id: 100 }], total_pedido: '29.00' };
        const a = ambiente({ replay });
        const resultado = await a.service.persistirNoContexto(a.executor, entrada(ator));
        assert.equal(resultado.repetido, true);
        assert.equal(resultado.pedido_id, 90);
        assert.equal(resultado.total_pedido, 29);
        assert.equal(resultado.valor_total_comanda, 34);
        assert.deepEqual(resultado.itens, [{ id: 100 }]);
        assert.deepEqual(a.chamadas.map(c => c.nome), ['replay']);
        assert.deepEqual(a.dados, { pedidos: [], itens: [], logs: [] });
    });
}

test('hash diferente retorna 409 e hash nulo somente permite replay público legado', async () => {
    for (const [ator, hash, permitido] of [[publico, 'outro', false], [admin, 'outro', false], [publico, null, true], [admin, null, false]]) {
        const a = ambiente({ replay: { id: 90, request_hash: hash, comanda: { id: 7, valor_total: 34 }, itens: [], total_pedido: 29 } });
        const resultado = a.service.persistirNoContexto(a.executor, entrada(ator));
        if (permitido) assert.equal((await resultado).repetido, true);
        else await assert.rejects(resultado, { statusCode: 409 });
        assert.deepEqual(a.dados, { pedidos: [], itens: [], logs: [] });
    }
});

test('falha de persistência é propagada ao dono da transação', async () => {
    const a = ambiente({ falha: 'itens' });
    await assert.rejects(a.service.persistirNoContexto(a.executor, entrada()), /falha de persistência/);
    assert.equal(a.dados.logs.length, 0);
    assert.equal(a.chamadas.some(c => c.nome === 'totalComanda'), false);
});

test('rejeita comanda inválida antes de hash ou consulta no núcleo', async () => {
    for (const comanda_id of ['abc', Number.NaN, 0, -1, 1.5, null, '']) {
        const a = ambiente();

        await assert.rejects(
            a.service.persistirNoContexto(a.executor, { ...entrada(admin), comanda_id }),
            { statusCode: 400, message: 'Comanda inválida.' }
        );

        assert.deepEqual(a.chamadas, []);
    }
});

test('auditoria administrativa usa identificador estável quando o nome não foi informado', async () => {
    const a = ambiente();

    await a.service.persistirNoContexto(a.executor, entrada({ tipo: 'admin', usuario_id: 8 }));

    assert.match(a.dados.logs[0].descricao, /por usuário #8\./);
    assert.doesNotMatch(a.dados.logs[0].descricao, /undefined/);
});

function transacaoFalsa() {
    const estado = { commits: 0, rollbacks: 0 };
    const trx = {
        async commit() { estado.commits += 1; },
        async rollback() { estado.rollbacks += 1; }
    };
    return { estado, trx, connection: { async transaction() { return trx; }, emitir() {} } };
}

test('criarAdmin usa o usuário autenticado, descarta autoria e preço do corpo e confirma a criação', async t => {
    const ambienteTransacao = transacaoFalsa();
    const service = new PedidosService({ connection: ambienteTransacao.connection, notificacoes: { notificarNovoPedido: async () => {} } });
    const recebido = [];
    t.mock.method(service, 'persistirNoContexto', async (trx, pedido) => {
        recebido.push({ trx, pedido });
        return { pedido_id: 91, repetido: false, itens: [], total_pedido: 12, valor_total_comanda: 17 };
    });

    const resultado = await service.criarAdmin('8', {
        comanda_id: 7,
        idempotency_key: 'pedido-admin-1',
        itens: [{ produto_id: 10, quantidade: 1, observacao: 'sem gelo', usuario_id: 999, origem: 'Cliente', preco_unitario: 0.01 }],
        usuario_id: 999,
        origem: 'Cliente',
        preco_unitario: 0.01
    }, { reqUrl: '/api/pedidos/admin' });

    assert.equal(resultado.repetido, false);
    assert.deepEqual(ambienteTransacao.estado, { commits: 1, rollbacks: 0 });
    assert.deepEqual(recebido, [{
        trx: ambienteTransacao.trx,
        pedido: {
            comanda_id: 7,
            idempotency_key: 'pedido-admin-1',
            itens: [{ produto_id: 10, quantidade: 1, observacao: 'sem gelo' }],
            ator: { tipo: 'admin', usuario_id: 8 },
            contextoReq: { reqUrl: '/api/pedidos/admin' }
        }
    }]);
});

test('criarAdmin confirma replay sem alterar seu resultado', async t => {
    const ambienteTransacao = transacaoFalsa();
    const service = new PedidosService({ connection: ambienteTransacao.connection, notificacoes: { notificarNovoPedido: async () => {} } });
    t.mock.method(service, 'persistirNoContexto', async () => ({ pedido_id: 91, repetido: true, itens: [], total_pedido: 12, valor_total_comanda: 17 }));

    const resultado = await service.criarAdmin(8, { comanda_id: 7, idempotency_key: 'pedido-admin-replay', itens: [{ produto_id: 10, quantidade: 1 }] });

    assert.equal(resultado.repetido, true);
    assert.deepEqual(ambienteTransacao.estado, { commits: 1, rollbacks: 0 });
});

test('criarAdmin emite o pedido confirmado somente após o commit', async t => {
    const ambienteTransacao = transacaoFalsa();
    const ordem = [];
    ambienteTransacao.connection.emitir = (sala, evento, payload) => {
        ordem.push(evento);
        assert.equal(ambienteTransacao.estado.commits, 1);
        if (evento === 'novo_pedido_cozinha') {
            assert.deepEqual({ sala, evento, payload }, {
                sala: 'cozinha',
                evento: 'novo_pedido_cozinha',
                payload: { pedido_id: 91, comanda_id: 7 }
            });
        }
    };
    const service = new PedidosService({ connection: ambienteTransacao.connection, notificacoes: { notificarNovoPedido: async () => {} } });
    t.mock.method(service, 'persistirNoContexto', async () => ({
        pedido_id: 91, repetido: false, itens: [], total_pedido: 12,
        valor_total_comanda: 17, comanda: { id: 7 }
    }));

    await service.criarAdmin(8, { comanda_id: 7, idempotency_key: 'pedido-admin-evento', itens: [{ produto_id: 10, quantidade: 1 }] });

    assert.deepEqual(ordem, ['novo_pedido_cozinha', 'comanda_atualizada', 'comandas_lista_atualizada', 'mesas_lista_atualizada']);
});

test('criarAdmin aciona a Central somente após commit e não no replay', async t => {
    const ordem = [];
    const trx = {
        async commit() { ordem.push('commit'); },
        async rollback() { assert.fail('rollback não esperado'); }
    };
    const service = new PedidosService({
        connection: { async transaction() { return trx; } },
        emitir: () => {},
        notificacoes: {
            async notificarNovoPedido(resultado) {
                ordem.push(['notificacao', resultado.pedido_id]);
            }
        }
    });
    t.mock.method(service, 'persistirNoContexto', async () => ({
        pedido_id: 91,
        repetido: false,
        itens: [{ id: 1 }],
        total_pedido: 12,
        valor_total_comanda: 17,
        comanda: { id: 7, mesa_id: 2 }
    }));

    await service.criarAdmin(8, { comanda_id: 7, idempotency_key: 'pedido-admin-central', itens: [{ produto_id: 10, quantidade: 1 }] });

    assert.deepEqual(ordem, ['commit', ['notificacao', 91]]);
});

test('criarAdmin mantém o pedido confirmado quando a Central falha', async t => {
    const ambienteTransacao = transacaoFalsa();
    const service = new PedidosService({
        connection: ambienteTransacao.connection,
        notificacoes: { async notificarNovoPedido() { throw new Error('Central indisponível'); } },
        logger: { warn: () => {} }
    });
    t.mock.method(service, 'persistirNoContexto', async () => ({
        pedido_id: 91,
        repetido: false,
        itens: [],
        total_pedido: 12,
        valor_total_comanda: 17,
        comanda: { id: 7, mesa_id: 2 }
    }));

    const resultado = await service.criarAdmin(8, { comanda_id: 7, idempotency_key: 'pedido-admin-central-falha', itens: [{ produto_id: 10, quantidade: 1 }] });

    assert.equal(resultado.pedido_id, 91);
    assert.deepEqual(ambienteTransacao.estado, { commits: 1, rollbacks: 0 });
});

test('criarAdmin desfaz a transação quando o núcleo falha', async t => {
    const ambienteTransacao = transacaoFalsa();
    const service = new PedidosService({ connection: ambienteTransacao.connection, notificacoes: { notificarNovoPedido: async () => {} } });
    t.mock.method(service, 'persistirNoContexto', async () => { throw new Error('produto inválido'); });

    await assert.rejects(service.criarAdmin(8, { comanda_id: 7, idempotency_key: 'pedido-admin-falha', itens: [{ produto_id: 10, quantidade: 1 }] }), /produto inválido/);

    assert.deepEqual(ambienteTransacao.estado, { commits: 0, rollbacks: 1 });
});

test('criarAdmin mantém envios com chaves distintas independentes no núcleo', async t => {
    const ambienteTransacao = transacaoFalsa();
    const service = new PedidosService({ connection: ambienteTransacao.connection, notificacoes: { notificarNovoPedido: async () => {} } });
    const chaves = [];
    t.mock.method(service, 'persistirNoContexto', async (_trx, pedido) => {
        chaves.push(pedido.idempotency_key);
        return { pedido_id: chaves.length, repetido: false, itens: [], total_pedido: 1, valor_total_comanda: chaves.length };
    });

    await service.criarAdmin(8, { comanda_id: 7, idempotency_key: 'pedido-admin-a', itens: [{ produto_id: 10, quantidade: 1 }] });
    await service.criarAdmin(8, { comanda_id: 7, idempotency_key: 'pedido-admin-b', itens: [{ produto_id: 10, quantidade: 1 }] });

    assert.deepEqual(chaves, ['pedido-admin-a', 'pedido-admin-b']);
});

test('criarAdmin rejeita usuário autenticado inválido antes de abrir transação', async () => {
    const ambienteTransacao = transacaoFalsa();
    const service = new PedidosService({ connection: ambienteTransacao.connection, notificacoes: { notificarNovoPedido: async () => {} } });

    await assert.rejects(service.criarAdmin('sem-id', { comanda_id: 7, idempotency_key: 'pedido-admin-invalido', itens: [{ produto_id: 10, quantidade: 1 }] }), { statusCode: 400 });

    assert.deepEqual(ambienteTransacao.estado, { commits: 0, rollbacks: 0 });
});

test('criarAdmin rejeita comanda inválida antes de abrir transação', async () => {
    for (const comanda_id of ['abc', Number.NaN, 0, -1, 1.5, null, '']) {
        let transacoes = 0;
        const service = new PedidosService({
            connection: {
                async transaction() {
                    transacoes += 1;
                    throw new Error('não deveria abrir transação');
                }
            }
        });

        await assert.rejects(
            service.criarAdmin(8, {
                comanda_id,
                idempotency_key: 'pedido-admin-comanda-invalida',
                itens: [{ produto_id: 10, quantidade: 1 }]
            }),
            { statusCode: 400, message: 'Comanda inválida.' }
        );
        assert.equal(transacoes, 0);
    }
});

test('criarAdmin normaliza comanda válida antes de delegar ao núcleo', async t => {
    const ambienteTransacao = transacaoFalsa();
    const service = new PedidosService({ connection: ambienteTransacao.connection, notificacoes: { notificarNovoPedido: async () => {} } });
    let recebido;
    t.mock.method(service, 'persistirNoContexto', async (_trx, pedido) => {
        recebido = pedido.comanda_id;
        return { pedido_id: 91, repetido: false, itens: [], total_pedido: 12, valor_total_comanda: 17 };
    });

    await service.criarAdmin(8, {
        comanda_id: '7',
        idempotency_key: 'pedido-admin-comanda-normalizada',
        itens: [{ produto_id: 10, quantidade: 1 }]
    });

    assert.equal(recebido, 7);
});

// O executor registra a consulta emitida pelo repositório sem conectar ao PostgreSQL.
function executorConsultas(respostas = []) {
    const consultas = [];
    function executor(tabela) {
        const consulta = { tabela, passos: [] };
        consultas.push(consulta);
        const query = {};
        for (const metodo of ['join', 'leftJoin', 'select', 'where', 'whereIn', 'whereNull', 'forUpdate', 'forShare', 'orderBy', 'insert', 'update', 'returning']) {
            query[metodo] = (...args) => { consulta.passos.push([metodo, ...args]); return query; };
        }
        query.first = () => { consulta.passos.push(['first']); return Promise.resolve(respostas.shift()); };
        query.then = (resolve, reject) => Promise.resolve(respostas.shift()).then(resolve, reject);
        return query;
    }
    executor.raw = (sql, bindings) => { consultas.push({ sql, bindings }); return Promise.resolve({}); };
    executor.fn = { now: () => 'agora' };
    return { executor, consultas };
}

test('repository serializa a chave no escopo do ator antes de procurar replay', async () => {
    const a = executorConsultas([undefined]);
    await new PedidosRepository().buscarReplay(a.executor, { usuario_id: 8 }, 'pedido-1234');
    assert.match(a.consultas[0].sql, /pg_advisory_xact_lock/);
    assert.deepEqual(a.consultas[0].bindings, ['usuario_id:8:pedido-1234']);
    assert.deepEqual(a.consultas[1].passos[0], ['where', { usuario_id: 8, idempotency_key: 'pedido-1234' }]);
});

test('repository bloqueia comanda e protege preço, produto e categoria disponíveis', async () => {
    const a = executorConsultas([{ id: 7 }, []]);
    const repository = new PedidosRepository();
    await repository.bloquearComanda(a.executor, 7);
    await repository.listarProdutosDisponiveis(a.executor, [10, 11]);
    assert.ok(a.consultas[0].passos.some(p => p[0] === 'forUpdate'));
    assert.ok(a.consultas[0].passos.some(p => p[0] === 'whereNull' && p[1] === 'deletado_em'));
    for (const filtro of [['where', 'p.ativo', true], ['where', 'c.ativo', true], ['where', 'p.preco', '>', 0], ['whereNull', 'p.deletado_em'], ['whereNull', 'c.deletado_em']]) {
        assert.ok(a.consultas[1].passos.some(p => JSON.stringify(p) === JSON.stringify(filtro)), JSON.stringify(filtro));
    }
    assert.ok(a.consultas[1].passos.some(p => p[0] === 'forUpdate' && p[1] === 'p'));
});

test('repository recalcula a comanda incluindo consumo anterior e excluindo itens deletados', async () => {
    const a = executorConsultas([{ total: '34.00' }, 1]);
    const total = await new PedidosRepository().recalcularTotalComanda(a.executor, 7);
    assert.equal(total, 34);
    const soma = a.consultas.find(c => c.sql);
    assert.match(soma.sql, /SUM\(preco_unitario \* quantidade\)/);
    assert.ok(a.consultas[0].passos.some(p => p[0] === 'whereNull' && p[1] === 'deletado_em'));
    assert.deepEqual(a.consultas.at(-1).passos.at(-1), ['update', { valor_total: 34, ultima_interacao_em: 'agora' }]);
});

test('repository lê pedido administrativo mesmo sem participante público', async () => {
    const a = executorConsultas([{ id: 90, solicitante_nome: 'Garçom' }, []]);
    await new PedidosRepository().buscarPedidoPorId(a.executor, 90);

    const consultaPedido = a.consultas[0];
    assert.ok(consultaPedido.passos.some(p => JSON.stringify(p) === JSON.stringify(['leftJoin', 'comanda_participantes as cp', 'pe.participante_id', 'cp.id'])));
    assert.ok(consultaPedido.passos.some(p => JSON.stringify(p) === JSON.stringify(['leftJoin', 'usuarios as u', 'pe.usuario_id', 'u.id'])));
    const coalesce = a.consultas.find(consulta => consulta.sql)?.sql;
    assert.match(coalesce, /COALESCE\(cp.nome, u.nome, c.cliente_nome, 'Atendimento'\)/);
});

test('buscarPedidoPorId formata o pedido administrativo sem participante', async () => {
    const repository = {
        async buscarPedidoPorId(_executor, id) {
            assert.equal(id, 90);
            return { id: 90, criado_em: '2026-09-07', solicitante_nome: 'Garçom' };
        },
        async listarItensPorPedido(_executor, id) {
            assert.equal(id, 90);
            return [{ id: 100, quantidade: 2, preco_unitario: '12.50', observacao: null,
                status_pedido: 'Preparando', produto_nome_snapshot: 'X', produto_nome_atual: 'Outro' }];
        }
    };
    const pedido = await new PedidosService({ repository }).buscarPedidoPorId(90, {});

    assert.deepEqual(pedido, {
        id: 90,
        criado_em: '2026-09-07',
        solicitante_nome: 'Garçom',
        status: 'Preparando',
        total: 25,
        itens: [{ id: 100, produto_nome: 'X', quantidade: 2, preco_unitario: 12.5,
            observacao: null, status: 'Preparando' }]
    });
});

// Substitui somente I/O externo: o fluxo público e o núcleo compartilhado são reais.
const conexaoPublica = { transaction: async () => { throw new Error('Transação não configurada no teste'); } };
globalThis.__pedidosTestConnection = conexaoPublica;
globalThis.__pedidosTestEmit = () => {};
const hooks = registerHooks({
    load(url, context, nextLoad) {
        if (url.endsWith('/database/connection.js')) {
            return { format: 'module', shortCircuit: true, source: 'export default globalThis.__pedidosTestConnection;' };
        }
        if (url.endsWith('/src/socket.js')) {
            return { format: 'module', shortCircuit: true, source: 'export function getIO() { return { to: room => ({ emit: (event, payload) => globalThis.__pedidosTestEmit(room, event, payload) }) }; }' };
        }
        return nextLoad(url, context);
    }
});
const { default: publicoService } = await import('../publico/publico.service.js');
hooks.deregister();

function contextoPublico(t, { replay = null, novaComanda = false, falha } = {}) {
    const eventos = [];
    const notificacoes = [];
    const contasSolicitadas = [];
    let commit = false;
    let rollback = false;
    const sessao = { id: 3, mesa_id: 2, nome: 'Maria', participante_id: novaComanda ? null : 4,
        comanda_id: novaComanda ? null : 7, qr_token_hash: hashToken('qr-mesa'), expira_em: '2999-01-01' };
    const registros = {
        sessoes_publicas: sessao,
        comandas: { id: 7, mesa_id: 2, status: 'Aberta', valor_total: 34 },
        mesas: { id: 2, numero: 5, qr_token: 'qr-mesa', status: novaComanda ? 'Livre' : 'Ocupada' },
        caixas: { id: 1, status: 'Aberto' }
    };
    const inseridos = [];
    const atualizados = [];
    const trx = tabela => {
        const query = {};
        for (const metodo of ['where', 'whereNull', 'forUpdate']) query[metodo] = () => query;
        query.first = async () => {
            if (!(tabela in registros)) throw new Error(`Consulta duplicada fora do núcleo: ${tabela}`);
            return registros[tabela];
        };
        query.insert = dados => {
            inseridos.push({ tabela, dados });
            query.returning = async () => [{ id: tabela === 'comandas' ? 7 : 4, ...dados }];
            return query;
        };
        query.update = async dados => { atualizados.push({ tabela, dados }); };
        return query;
    };
    trx.fn = { now: () => 'agora' };
    trx.commit = async () => { commit = true; };
    trx.rollback = async () => { rollback = true; };
    const a = ambiente({ executor: trx, replay, falha });
    const repositoryAnterior = pedidosCore.repository;
    pedidosCore.repository = a.repository;
    t.after(() => { pedidosCore.repository = repositoryAnterior; });
    t.mock.method(conexaoPublica, 'transaction', async () => trx);
    t.mock.method(publicoService, 'buscarComandaAtiva', async () => novaComanda ? null : { id: 7, status: 'Aberta', mesa_id: 2 });
    t.mock.method(publicoService, 'buscarParticipante', async () => ({ id: 4, comanda_id: 7, nome: 'Maria', ativo: true }));
    t.mock.method(publicoService, 'buscarPedidoPorId', async id => { assert.equal(commit, true); return { id, itens: [{ produto_nome: 'X' }] }; });
    t.mock.method(notificacoesService, 'notificarNovoPedido', async resultado => notificacoes.push(resultado));
    t.mock.method(notificacoesService, 'notificarContaSolicitada', async comanda => contasSolicitadas.push(comanda));
    globalThis.__pedidosTestEmit = (room, evento) => { assert.equal(commit, true, 'evento somente após commit'); eventos.push({ room, evento }); };
    return { a, sessao, eventos, notificacoes, contasSolicitadas, inseridos, atualizados, estado: () => ({ commit, rollback }) };
}

test('público delega criação ao núcleo e preserva retorno e eventos após commit', async t => {
    const c = contextoPublico(t);
    t.mock.method(publicoService, 'garantirLojaAberta', async () => {});
    const resultado = await publicoService.finalizarPedido(c.sessao, entrada());
    assert.deepEqual(resultado, { pedido: { id: 90, itens: [{ produto_nome: 'X' }] }, repetido: false });
    assert.match(c.a.dados.pedidos[0].request_hash, /^[a-f0-9]{64}$/);
    assert.equal(c.a.dados.itens.length, 2);
    assert.equal(c.eventos.length, 5);
    assert.ok(c.eventos.some(e => e.room === 'mesas' && e.evento === 'mesas_lista_atualizada'));
    assert.deepEqual(c.estado(), { commit: true, rollback: false });
});

test('público aciona a Central após commit, mas não no replay', async t => {
    const c = contextoPublico(t);
    t.mock.method(publicoService, 'garantirLojaAberta', async () => {});

    await publicoService.finalizarPedido(c.sessao, entrada());

    assert.deepEqual(c.notificacoes.map(resultado => resultado.pedido_id), [90]);
    assert.deepEqual(c.estado(), { commit: true, rollback: false });
});

test('solicitação pública de conta aciona a Central somente após commit', async t => {
    const c = contextoPublico(t);
    t.mock.method(publicoService, 'resumoComanda', async () => {
        assert.deepEqual(c.estado(), { commit: true, rollback: false });
        return { status: 'Aguardando Pagamento' };
    });

    await publicoService.solicitarConta(c.sessao);

    assert.deepEqual(c.contasSolicitadas, [{ id: 7, mesa_id: 2 }]);
});

test('público reconhece replay no núcleo antes de checar loja ou comanda e não emite eventos', async t => {
    const c = contextoPublico(t, { replay: { id: 90, request_hash: calcularRequestHash(entrada()),
        comanda: { id: 7, valor_total: 34, status: 'Paga' }, itens: [], total_pedido: 29 } });
    t.mock.method(publicoService, 'garantirLojaAberta', async () => { throw new Error('Loja fechada'); });
    t.mock.method(publicoService, 'buscarComandaAtiva', async () => { throw new Error('Comanda encerrada'); });
    assert.equal((await publicoService.finalizarPedido(c.sessao, entrada())).repetido, true);
    assert.deepEqual(c.a.chamadas.map(c => c.nome), ['replay']);
    assert.equal(c.eventos.length, 0);
    assert.deepEqual(c.notificacoes, []);
    assert.deepEqual(c.estado(), { commit: true, rollback: false });
});

test('público mantém criação de comanda e participante antes da persistência compartilhada', async t => {
    const c = contextoPublico(t, { novaComanda: true });
    t.mock.method(publicoService, 'garantirLojaAberta', async () => {});
    await publicoService.finalizarPedido(c.sessao, entrada());
    assert.deepEqual(c.inseridos.map(i => i.tabela), ['comandas', 'comanda_participantes']);
    assert.equal(c.atualizados[0].dados.comanda_id, 7);
    assert.equal(c.atualizados[0].dados.participante_id, 4);
    assert.equal(c.atualizados[1].dados.status, 'Ocupada');
    assert.equal(c.a.dados.pedidos[0].participante_id, 4);
});

test('público desfaz a transação e não emite eventos se núcleo falhar', async t => {
    const c = contextoPublico(t, { falha: 'itens' });
    t.mock.method(publicoService, 'garantirLojaAberta', async () => {});
    await assert.rejects(publicoService.finalizarPedido(c.sessao, entrada()), /falha de persistência/);
    assert.deepEqual(c.estado(), { commit: false, rollback: true });
    assert.equal(c.eventos.length, 0);
});

test('estoque usa a mesma transação e identidade do pedido, replay não baixa novamente', async()=>{
    const a=ambiente();
    await a.service.persistirNoContexto(a.executor,entrada(publico));
    const baixa=a.chamadas.find(c=>c.nome==='estoque').args;
    assert.deepEqual(baixa.dados,{tipo:'PEDIDO_QR',usuario_id:null,origem_tipo:'PEDIDO',referencia:90});
    assert.deepEqual(baixa.linhas.map(i=>i.id),[100,101]);
    const b=ambiente({falha:'estoque'});
    await assert.rejects(b.service.persistirNoContexto(b.executor,entrada(admin)),/falha de persistência/);
    assert.equal(b.chamadas.some(c=>c.nome==='totalComanda'),false);
});
