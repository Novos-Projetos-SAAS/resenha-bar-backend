import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { executarNotificacaoPosCommit, NotificacoesService } from './notificacoes.service.js';
import { TIPOS_NOTIFICACAO } from './notificacoes.constants.js';

function criarHarness(overrides = {}) {
    const calls = [];
    const repository = {
        buscarPorChaveLogica: async () => null,
        buscarDestinatariosPorPermissoes: async (_db, permissoes) => {
            calls.push(['permissoes', permissoes]);
            return [11, 22];
        },
        criarNotificacao: async (_db, dados) => {
            calls.push(['criar', dados]);
            return { id: 501, ...dados, criado_em: '2026-09-09T00:00:00.000Z' };
        },
        materializarDestinatarios: async (_db, id, usuarios) => {
            calls.push(['destinatarios', id, usuarios]);
        },
        ...overrides
    };
    const connection = { transaction: async callback => callback({}) };
    const realtime = { emitirNova: async payload => calls.push(['emitir', payload.id]) };
    return {
        service: new NotificacoesService({ repository, connection, realtime, logger: { warn: () => {} } }),
        calls
    };
}

test('novo pedido materializa cozinha.fila e emite após persistir', async () => {
    const { service, calls } = criarHarness();
    const result = await service.criarEvento({
        tipo: TIPOS_NOTIFICACAO.NOVO_PEDIDO,
        pedidoId: 70,
        comandaId: 9,
        mesaId: 3,
        titulo: 'Novo pedido',
        mensagem: 'Mesa 4 · 3 itens',
        dados: { quantidade_itens: 3 }
    });

    assert.equal(result.id, 501);
    assert.deepEqual(calls[0], ['permissoes', ['cozinha.fila']]);
    assert.deepEqual(calls[2], ['destinatarios', 501, [11, 22]]);
    assert.deepEqual(calls[3], ['emitir', 501]);
});

test('dedupe retorna notificação existente sem materializar novamente', async () => {
    const existente = { id: 99, tipo: 'NOVO_PEDIDO', pedido_id: 70 };
    const { service, calls } = criarHarness({
        buscarPorChaveLogica: async () => existente
    });
    const result = await service.criarEvento({ tipo: 'NOVO_PEDIDO', pedidoId: 70 });
    assert.equal(result.id, 99);
    assert.deepEqual(calls, []);
});

test('identificador de pedido inválido retorna erro de domínio 400', async () => {
    const { service } = criarHarness();

    await assert.rejects(
        service.criarEvento({
            tipo: TIPOS_NOTIFICACAO.NOVO_PEDIDO,
            pedidoId: 'invalido',
            titulo: 'Novo pedido',
            mensagem: 'Mesa 4 · 3 itens'
        }),
        error => error.statusCode === 400 && /Pedido inválido/.test(error.message)
    );
});

test('falha de realtime não desfaz notificação já persistida', async () => {
    const { service } = criarHarness();
    service.realtime.emitirNova = async () => { throw new Error('socket indisponível'); };

    const result = await service.criarEvento({
        tipo: TIPOS_NOTIFICACAO.NOVO_PEDIDO,
        pedidoId: 70,
        titulo: 'Novo pedido',
        mensagem: 'Mesa 4 · 3 itens'
    });

    assert.equal(result.id, 501);
});

test('serviço sem conexão injetada usa a conexão padrão no dedupe e na transação', async t => {
    const chamadas = [];
    const trx = {};
    const conexaoPadrao = {
        transaction: async callback => {
            chamadas.push(['transaction', conexaoPadrao]);
            return callback(trx);
        }
    };
    const valorAnterior = globalThis.__notificacoesTestDefaultConnection;
    globalThis.__notificacoesTestDefaultConnection = conexaoPadrao;
    const hooks = registerHooks({
        load(url, context, nextLoad) {
            if (url.endsWith('/database/connection.js')) {
                return {
                    format: 'module',
                    shortCircuit: true,
                    source: 'export default globalThis.__notificacoesTestDefaultConnection;'
                };
            }
            return nextLoad(url, context);
        }
    });
    t.after(() => {
        hooks.deregister();
        if (valorAnterior === undefined) delete globalThis.__notificacoesTestDefaultConnection;
        else globalThis.__notificacoesTestDefaultConnection = valorAnterior;
    });

    const service = new NotificacoesService({
        repository: {
            buscarPorChaveLogica: async executor => {
                chamadas.push(['dedupe', executor]);
                return null;
            },
            buscarDestinatariosPorPermissoes: async executor => {
                chamadas.push(['destinatarios', executor]);
                return [];
            },
            criarNotificacao: async executor => {
                chamadas.push(['criar', executor]);
                return { id: 502 };
            },
            materializarDestinatarios: async executor => {
                chamadas.push(['materializar', executor]);
            }
        },
        realtime: null
    });

    const resultado = await service.criarEvento({
        tipo: TIPOS_NOTIFICACAO.NOVO_PEDIDO,
        pedidoId: 71,
        titulo: 'Novo pedido',
        mensagem: 'Mesa 5 · 1 item'
    });

    assert.equal(resultado.id, 502);
    assert.equal(chamadas[0][1], conexaoPadrao);
    assert.equal(chamadas[1][1], conexaoPadrao);
    assert.ok(chamadas.slice(2).every(([, executor]) => executor === trx));
});

test('marcar lida usa sempre o usuario autenticado e rejeita relação ausente', async () => {
    const repository = {
        marcarLida: async (_db, usuarioId, notificacaoId) =>
            usuarioId === 5 && notificacaoId === 9 ? { notificacao_id: 9, usuario_id: 5, lida_em: 'agora' } : null
    };
    const service = new NotificacoesService({ repository, connection: {}, realtime: null });
    assert.equal((await service.marcarLida(5, 9)).usuario_id, 5);
    await assert.rejects(() => service.marcarLida(5, 999), error => error.statusCode === 404);
});

test('marcar lida emite a atualização somente depois de persistir', async () => {
    const ordem = [];
    const relacao = { notificacao_id: 9, usuario_id: 5, lida_em: 'agora' };
    const service = new NotificacoesService({
        repository: {
            marcarLida: async () => {
                ordem.push('persistir');
                return relacao;
            }
        },
        connection: {},
        realtime: {
            emitirLeitura: async (usuarioId, payload) => ordem.push({ usuarioId, payload })
        }
    });

    assert.equal(await service.marcarLida(5, 9), relacao);
    assert.deepEqual(ordem, ['persistir', { usuarioId: 5, payload: relacao }]);
});

test('marcar todas lidas emite somente as relações persistidas para o usuário', async () => {
    let emissao;
    const relacoesAtualizadas = [
        { notificacao_id: 10, usuario_id: 4, lida_em: '2026-09-10T12:00:00.000Z' },
        { notificacao_id: 11, usuario_id: 4, lida_em: '2026-09-10T12:00:00.000Z' }
    ];
    const service = new NotificacoesService({
        repository: { marcarTodasLidas: async () => relacoesAtualizadas },
        connection: {},
        realtime: {
            emitirLeitura: async (usuarioId, payload) => { emissao = { usuarioId, payload }; }
        }
    });

    assert.equal(await service.marcarTodasLidas(4), 2);
    assert.deepEqual(emissao, {
        usuarioId: 4,
        payload: { todas: true, atualizadas: 2, notificacoes: relacoesAtualizadas }
    });
});

test('marcar todas não inclui leitura posterior nem relação de outro usuário no evento', async () => {
    const relacoes = [
        { notificacao_id: 10, usuario_id: 4, lida_em: null },
        { notificacao_id: 10, usuario_id: 8, lida_em: null }
    ];
    let emissao;
    const service = new NotificacoesService({
        repository: {
            marcarTodasLidas: async (_db, usuarioId) => relacoes
                .filter(relacao => relacao.usuario_id === usuarioId && relacao.lida_em === null)
                .map(relacao => ({ ...relacao, lida_em: '2026-09-10T12:00:00.000Z' }))
        },
        connection: {},
        realtime: { emitirLeitura: async (_usuarioId, payload) => { emissao = payload; } }
    });

    assert.equal(await service.marcarTodasLidas(4), 1);
    relacoes.push({ notificacao_id: 12, usuario_id: 4, lida_em: null });

    assert.deepEqual(emissao.notificacoes, [
        { notificacao_id: 10, usuario_id: 4, lida_em: '2026-09-10T12:00:00.000Z' }
    ]);
    assert.equal(relacoes.find(relacao => relacao.usuario_id === 8).lida_em, null);
});

test('preferências ausentes retornam todas ligadas', async () => {
    const service = new NotificacoesService({
        repository: { obterPreferencias: async () => null },
        connection: {},
        realtime: null
    });
    assert.deepEqual(await service.obterPreferencias(7), {
        notificacoes_ativas: true,
        mostrar_badge: true,
        mostrar_toast: true,
        tocar_som: true
    });
});

test('preferências aceitam somente booleanos', async () => {
    const service = new NotificacoesService({ repository: {}, connection: {} });
    await assert.rejects(
        () => service.salvarPreferencias(7, { mostrar_badge: 'sim' }),
        error => error.statusCode === 400
    );
});

test('histórico normaliza filtros e mantém paginação isolada pelo usuário', async () => {
    let capturado;
    const service = new NotificacoesService({
        repository: {
            listarDoUsuario: async (_db, usuarioId, filtros) => {
                capturado = { usuarioId, filtros };
                return { notificacoes: [{ id: 31, usuario_id: 7 }], paginacao: { total_registros: 1 } };
            }
        },
        connection: {},
        realtime: null
    });

    const resultado = await service.listarDoUsuario(7, {
        estado: 'nao_lidas',
        tipo: 'PEDIDO_PRONTO',
        pagina: '2',
        limite: '10'
    });

    assert.deepEqual(resultado.notificacoes, [{ id: 31, usuario_id: 7 }]);
    assert.deepEqual(capturado, {
        usuarioId: 7,
        filtros: { estado: 'nao_lidas', tipo: 'PEDIDO_PRONTO', pagina: 2, limite: 10 }
    });
});

test('resumo retorna somente a contagem de não lidas pendentes do usuário', async () => {
    let usuarioCapturado;
    const service = new NotificacoesService({
        repository: {
            obterResumo: async (_db, usuarioId) => {
                usuarioCapturado = usuarioId;
                return { total: '3' };
            }
        },
        connection: {},
        realtime: null
    });

    assert.deepEqual(await service.obterResumo(8), { nao_lidas_pendentes: 3 });
    assert.equal(usuarioCapturado, 8);
});

test('marcar todas lidas delega somente o usuário autenticado', async () => {
    let usuarioCapturado;
    const service = new NotificacoesService({
        repository: {
            marcarTodasLidas: async (_db, usuarioId) => {
                usuarioCapturado = usuarioId;
                return [{ notificacao_id: 4, usuario_id: usuarioId, lida_em: 'agora' }];
            }
        },
        connection: {},
        realtime: null
    });

    assert.equal(await service.marcarTodasLidas(4), 1);
    assert.equal(usuarioCapturado, 4);
});

test('salvar preferências delega somente os campos recebidos ao upsert atômico', async () => {
    let dadosPersistidos;
    const service = new NotificacoesService({
        repository: {
            obterPreferencias: async () => ({
                notificacoes_ativas: false,
                mostrar_badge: true,
                mostrar_toast: false,
                tocar_som: true
            }),
            salvarPreferencias: async (_db, usuarioId, preferencias) => {
                dadosPersistidos = { usuarioId, preferencias };
                return {
                    notificacoes_ativas: false,
                    mostrar_badge: false,
                    mostrar_toast: false,
                    tocar_som: true
                };
            }
        },
        connection: {},
        realtime: null
    });

    assert.deepEqual(await service.salvarPreferencias(3, { mostrar_badge: false }), {
        notificacoes_ativas: false,
        mostrar_badge: false,
        mostrar_toast: false,
        tocar_som: true
    });
    assert.deepEqual(dadosPersistidos, {
        usuarioId: 3,
        preferencias: {
            mostrar_badge: false
        }
    });
});

test('preferências são emitidas somente depois do upsert', async () => {
    const ordem = [];
    const preferencias = {
        notificacoes_ativas: true,
        mostrar_badge: false,
        mostrar_toast: true,
        tocar_som: true
    };
    const service = new NotificacoesService({
        repository: {
            salvarPreferencias: async () => {
                ordem.push('persistir');
                return preferencias;
            }
        },
        connection: {},
        realtime: {
            emitirPreferencias: async (usuarioId, payload) => ordem.push({ usuarioId, payload })
        }
    });

    assert.deepEqual(await service.salvarPreferencias(3, { mostrar_badge: false }), preferencias);
    assert.deepEqual(ordem, ['persistir', { usuarioId: 3, payload: preferencias }]);
});

test('falha de realtime na leitura não desfaz a alteração persistida', async () => {
    const relacao = { notificacao_id: 9, usuario_id: 5, lida_em: 'agora' };
    let tentativas = 0;
    const avisos = [];
    const service = new NotificacoesService({
        repository: { marcarLida: async () => relacao },
        connection: {},
        logger: { warn: (...args) => avisos.push(args) },
        realtime: {
            emitirLeitura: async () => {
                tentativas += 1;
                throw new Error('socket indisponível');
            }
        }
    });

    assert.equal(await service.marcarLida(5, 9), relacao);
    assert.equal(tentativas, 1);
    assert.deepEqual(avisos, [[
        'Não foi possível emitir emitirLeitura em tempo real:',
        'socket indisponível'
    ]]);
});

test('patches concorrentes preservam preferências que não foram enviadas', async () => {
    const persistido = {
        notificacoes_ativas: true,
        mostrar_badge: true,
        mostrar_toast: true,
        tocar_som: true
    };
    let leituras = 0;
    let liberarLeituras;
    const ambasLeituras = new Promise(resolve => { liberarLeituras = resolve; });
    const repository = {
        obterPreferencias: async () => {
            leituras += 1;
            if (leituras === 2) liberarLeituras();
            await ambasLeituras;
            return { ...persistido };
        },
        salvarPreferencias: async (_db, _usuarioId, patch) => {
            Object.assign(persistido, patch);
            return { ...persistido };
        }
    };
    const service = new NotificacoesService({ repository, connection: {}, realtime: null });

    await Promise.all([
        service.salvarPreferencias(9, { mostrar_badge: false }),
        service.salvarPreferencias(9, { mostrar_toast: false })
    ]);

    assert.deepEqual(persistido, {
        notificacoes_ativas: true,
        mostrar_badge: false,
        mostrar_toast: false,
        tocar_som: true
    });
    assert.equal(leituras, 0);
});

test('histórico rejeita página decimal ou inválida', async () => {
    const service = new NotificacoesService({
        repository: { listarDoUsuario: async () => assert.fail('consulta não deveria executar') },
        connection: {}
    });

    await assert.rejects(
        () => service.listarDoUsuario(7, { pagina: '1.5' }),
        error => error.statusCode === 400
    );
    await assert.rejects(
        () => service.listarDoUsuario(7, { pagina: 'não-numérica' }),
        error => error.statusCode === 400
    );
});

function criarServiceComStatus(statusAtivos, { aoCriar, aoResolver } = {}) {
    const contexto = {
        pedido_id: 44,
        comanda_id: 9,
        mesa_id: 3,
        numero_mesa: 4,
        statusAtivos,
        quantidadeItens: statusAtivos.length
    };
    const repository = {
        obterContextoPedido: async (_db, pedidoId) => ({ ...contexto, pedido_id: pedidoId }),
        resolverPorChaveLogica: async (_db, chave) => {
            aoResolver?.(chave);
            return null;
        }
    };
    const service = new NotificacoesService({
        connection: {},
        repository,
        realtime: { emitirResolucao: async () => {} }
    });
    service.criarEvento = async entrada => {
        aoCriar?.(entrada);
        return entrada;
    };
    return service;
}

test('novo pedido resolve quando existe item ativo em Preparando', async () => {
    const resolvidas = [];
    const service = criarServiceComStatus(['Pendente', 'Preparando'], {
        aoResolver: chave => resolvidas.push(chave)
    });

    await service.avaliarPedidoAposMudanca(33);

    assert.deepEqual(resolvidas[0], { tipo: 'NOVO_PEDIDO', pedidoId: 33 });
});

test('pedido pronto nasce quando nenhum ativo está Pendente ou Preparando', async () => {
    const criadas = [];
    const service = criarServiceComStatus(['Pronto', 'Entregue'], {
        aoCriar: entrada => criadas.push(entrada)
    });

    await service.avaliarPedidoAposMudanca(44);

    assert.deepEqual(criadas[0], {
        tipo: 'PEDIDO_PRONTO',
        pedidoId: 44,
        comandaId: 9,
        mesaId: 3,
        titulo: 'Pedido pronto',
        mensagem: 'Mesa 4 · pedido pronto para entrega',
        dados: { quantidade_itens: 2 }
    });
});

test('pedido pronto resolve quando todos os ativos estão Entregue', async () => {
    const resolvidas = [];
    const service = criarServiceComStatus(['Entregue', 'Entregue'], {
        aoResolver: chave => resolvidas.push(chave)
    });

    await service.avaliarPedidoAposMudanca(55);

    assert.ok(resolvidas.some(chave => chave.tipo === 'PEDIDO_PRONTO' && chave.pedidoId === 55));
});

test('zero itens ativos não cria Pedido pronto', async () => {
    const criadas = [];
    const service = criarServiceComStatus([], { aoCriar: entrada => criadas.push(entrada) });

    await service.avaliarPedidoAposMudanca(66);

    assert.equal(criadas.length, 0);
});

test('novo pedido usa o contexto persistido para compor a mesa e a quantidade reais', async () => {
    const service = new NotificacoesService({
        connection: {},
        repository: {
            obterContextoPedido: async () => ({ comanda_id: 9, mesa_id: 3, numero_mesa: 14, quantidadeItens: 2 })
        },
        realtime: null
    });
    let criada;
    service.criarEvento = async entrada => { criada = entrada; return entrada; };

    await service.notificarNovoPedido({
        pedido_id: 70,
        comanda: { id: 9, mesa_id: 3 },
        itens: [{ id: 1 }, { id: 2 }]
    });

    assert.deepEqual(criada, {
        tipo: 'NOVO_PEDIDO',
        pedidoId: 70,
        comandaId: 9,
        mesaId: 3,
        titulo: 'Novo pedido',
        mensagem: 'Mesa 14 · 2 itens',
        dados: { quantidade_itens: 2 }
    });
});

test('conta solicitada usa o número real da mesa e a resolução só emite para destinatários materializados', async () => {
    const eventos = [];
    const service = new NotificacoesService({
        connection: {},
        repository: {
            obterContextoComanda: async () => ({ comanda_id: 12, mesa_id: 4, numero_mesa: 8 }),
            resolverPorChaveLogica: async () => ({ id: 99, tipo: 'CONTA_SOLICITADA', resolvida_em: 'agora' }),
            listarDestinatariosDaNotificacao: async () => [7, 8]
        },
        realtime: { emitirResolucao: async notificacao => eventos.push(notificacao) }
    });
    let criada;
    service.criarEvento = async entrada => { criada = entrada; return entrada; };

    await service.notificarContaSolicitada({ id: 12, mesa_id: 4 });
    await service.resolverContaSolicitada(12);

    assert.deepEqual(criada, {
        tipo: 'CONTA_SOLICITADA',
        comandaId: 12,
        mesaId: 4,
        titulo: 'Conta solicitada',
        mensagem: 'Mesa 8 · conta solicitada',
        dados: null
    });
    assert.deepEqual(eventos, [{
        id: 99,
        tipo: 'CONTA_SOLICITADA',
        resolvida_em: 'agora',
        destinatarios: [7, 8]
    }]);
});

function criarConvergenciaConta(statusFinal) {
    let liberarContexto;
    let sinalizarContexto;
    const contextoIniciado = new Promise(resolve => { sinalizarContexto = resolve; });
    const contextoLiberado = new Promise(resolve => { liberarContexto = resolve; });
    const estado = { status: 'Aguardando Pagamento', notificacao: null };
    const chavesCoordenadas = [];
    let leiturasContexto = 0;
    const repository = {
        adquirirBloqueioChaveLogica: async (_trx, chave) => chavesCoordenadas.push(chave),
        buscarPorChaveLogica: async () => estado.notificacao,
        obterContextoComanda: async () => {
            leiturasContexto += 1;
            if (leiturasContexto === 1) {
                sinalizarContexto();
                await contextoLiberado;
                return { comanda_id: 7, mesa_id: 2, numero_mesa: 4, status: 'Aguardando Pagamento' };
            }
            return { comanda_id: 7, mesa_id: 2, numero_mesa: 4, status: estado.status };
        },
        eventoEstaResolvido: async () => ['Paga', 'Cancelada'].includes(estado.status),
        buscarDestinatariosPorPermissoes: async () => [],
        criarNotificacao: async (_trx, dados) => {
            estado.notificacao = { id: 71, ...dados, resolvida_em: null };
            return estado.notificacao;
        },
        materializarDestinatarios: async () => {},
        resolverPorChaveLogica: async () => {
            if (!estado.notificacao || estado.notificacao.resolvida_em) return null;
            estado.notificacao = { ...estado.notificacao, resolvida_em: '2026-09-10T12:00:00.000Z' };
            return estado.notificacao;
        },
        listarDestinatariosDaNotificacao: async () => []
    };
    const connection = { transaction: async callback => callback({}) };
    const service = new NotificacoesService({ repository, connection, realtime: null });
    return {
        service,
        estado,
        chavesCoordenadas,
        contextoIniciado,
        resolverContexto: () => {
            estado.status = statusFinal;
            liberarContexto();
        }
    };
}

for (const statusFinal of ['Paga', 'Cancelada']) {
    test(`solicitação de conta converge para histórico resolvido quando ${statusFinal} ocorre antes da criação`, async () => {
        const cenario = criarConvergenciaConta(statusFinal);
        const criacao = cenario.service.notificarContaSolicitada({ id: 7, mesa_id: 2 });
        await cenario.contextoIniciado;

        cenario.resolverContexto();
        await cenario.service.resolverContaSolicitada(7);
        const notificacao = await criacao;

        assert.equal(notificacao.resolvida_em, '2026-09-10T12:00:00.000Z');
        assert.deepEqual(cenario.chavesCoordenadas.map(chave => ({
            tipo: chave.tipo,
            comandaId: chave.comandaId
        })), [
            { tipo: 'CONTA_SOLICITADA', comandaId: 7 },
            { tipo: 'CONTA_SOLICITADA', comandaId: 7 }
        ]);
    });
}

function criarConvergenciaPedido(statusFinal) {
    let liberarContexto;
    let sinalizarContexto;
    const contextoIniciado = new Promise(resolve => { sinalizarContexto = resolve; });
    const contextoLiberado = new Promise(resolve => { liberarContexto = resolve; });
    const estado = { statusAtivos: ['Pendente'], notificacoes: new Map() };
    const chavesCoordenadas = [];
    let leiturasContexto = 0;
    const chaveDaNotificacao = ({ tipo, pedidoId }) => `${tipo}:${pedidoId}`;
    const repository = {
        adquirirBloqueioChaveLogica: async (_trx, chave) => chavesCoordenadas.push(chave),
        buscarPorChaveLogica: async (_db, chave) => estado.notificacoes.get(chaveDaNotificacao(chave)) || null,
        obterContextoPedido: async (_db, pedidoId) => {
            leiturasContexto += 1;
            if (leiturasContexto === 1) {
                sinalizarContexto();
                await contextoLiberado;
                return {
                    pedido_id: pedidoId,
                    comanda_id: 9,
                    mesa_id: 3,
                    numero_mesa: 4,
                    statusAtivos: ['Pendente'],
                    quantidadeItens: 1
                };
            }
            return {
                pedido_id: pedidoId,
                comanda_id: 9,
                mesa_id: 3,
                numero_mesa: 4,
                statusAtivos: estado.statusAtivos,
                quantidadeItens: estado.statusAtivos.length
            };
        },
        eventoEstaResolvido: async (_trx, chave) => chave.tipo === 'NOVO_PEDIDO'
            ? estado.statusAtivos.some(status => ['Preparando', 'Pronto', 'Entregue'].includes(status))
            : estado.statusAtivos.length > 0 && estado.statusAtivos.every(status => status === 'Entregue'),
        buscarDestinatariosPorPermissoes: async () => [],
        criarNotificacao: async (_trx, dados) => {
            const notificacao = { id: estado.notificacoes.size + 1, ...dados, resolvida_em: null };
            estado.notificacoes.set(`${dados.tipo}:${dados.pedido_id}`, notificacao);
            return notificacao;
        },
        materializarDestinatarios: async () => {},
        resolverPorChaveLogica: async (_db, chave) => {
            const existente = estado.notificacoes.get(chaveDaNotificacao(chave));
            if (!existente || existente.resolvida_em) return null;
            const resolvida = { ...existente, resolvida_em: '2026-09-10T12:00:00.000Z' };
            estado.notificacoes.set(chaveDaNotificacao(chave), resolvida);
            return resolvida;
        },
        listarDestinatariosDaNotificacao: async () => []
    };
    const service = new NotificacoesService({
        repository,
        connection: { transaction: async callback => callback({}) },
        realtime: null
    });
    return {
        service,
        estado,
        chavesCoordenadas,
        contextoIniciado,
        resolverContexto: () => {
            estado.statusAtivos = statusFinal;
            liberarContexto();
        }
    };
}

for (const statusFinal of [['Preparando'], ['Entregue']]) {
    test(`pedido converge para histórico resolvido quando ${statusFinal.join(', ')} ocorre antes da criação`, async () => {
        const cenario = criarConvergenciaPedido(statusFinal);
        const criacao = cenario.service.notificarNovoPedido({
            pedido_id: 33,
            comanda: { id: 9, mesa_id: 3 },
            itens: [{ id: 1 }]
        });
        await cenario.contextoIniciado;

        cenario.resolverContexto();
        await cenario.service.avaliarPedidoAposMudanca(33);
        await criacao;

        assert.ok([...cenario.estado.notificacoes.values()].every(
            notificacao => notificacao.resolvida_em === '2026-09-10T12:00:00.000Z'
        ));
        assert.ok(cenario.chavesCoordenadas.some(chave => (
            chave.tipo === 'NOVO_PEDIDO' && chave.pedidoId === 33
        )));
    });
}

test('falha pós-commit da Central é registrada sem rejeitar a ação principal', async () => {
    const avisos = [];

    await executarNotificacaoPosCommit(
        async () => { throw new Error('Central indisponível'); },
        { warn: (...args) => avisos.push(args) }
    );

    assert.deepEqual(avisos, [[
        'Falha pós-commit na Central de Notificações:',
        'Central indisponível'
    ]]);
});
