import { filtrarDisponiveisEstoque } from '../estoque/disponibilidade.query.js';
import crypto from 'crypto';
import connection from '../../database/connection.js';
import lancarErro from '../../utils/error.utils.js';
import statusLojaService from '../status-loja/status-loja.service.js';
import pedidosService from '../pedidos/pedidos.service.js';
import { emitirPedidoConfirmado } from '../pedidos/pedidos.realtime.js';
import notificacoesService, { executarNotificacaoPosCommit } from '../notificacoes/notificacoes.service.js';
import { getIO } from '../../socket.js';
import { salaPublicaMesa } from '../../realtime/rooms.js';
import {
    agruparStatusPedido,
    hashToken,
    validarIdempotencyKey,
    validarItensPedido,
    validarNomePublico
} from './publico.utils.js';

const STATUS_COMANDA_ATIVA = ['Aberta', 'Aguardando Pagamento'];
const DURACAO_SESSAO_MS = 24 * 60 * 60 * 1000;

function emitir(room, evento, payload) {
    try {
        getIO().to(room).emit(evento, payload);
    } catch {
        // Socket pode não estar inicializado em testes/scripts. A API continua funcionando.
    }
}

function emitirPublicoAtualizado(mesaId, motivo, payload = {}) {
    const sala = salaPublicaMesa(mesaId);
    if (!sala) return;

    emitir(sala, 'publico_atualizado', {
        motivo,
        ...payload
    });
}

function expiracaoNovaSessao() {
    return new Date(Date.now() + DURACAO_SESSAO_MS);
}

function sessaoExpirada(sessao) {
    return new Date(sessao.expira_em).getTime() <= Date.now();
}

class PublicoService {
    async buscarMesaPorQr(qrToken, executor = connection, bloquear = false) {
        const token = typeof qrToken === 'string' ? qrToken.trim() : '';

        if (!token) {
            lancarErro('QR Code da mesa não informado.', 400);
        }

        let query = executor('mesas')
            .where({ qr_token: token })
            .whereNull('deletado_em');

        if (bloquear) query = query.forUpdate();

        const mesa = await query.first();

        if (!mesa) {
            lancarErro('QR Code inválido ou mesa indisponível.', 404);
        }

        return mesa;
    }

    async buscarComandaAtiva(mesaId, executor = connection, bloquear = false) {
        let query = executor('comandas')
            .where({ mesa_id: mesaId })
            .whereIn('status', STATUS_COMANDA_ATIVA)
            .whereNull('deletado_em')
            .orderBy('criado_em', 'desc');

        if (bloquear) query = query.forUpdate();

        return query.first();
    }

    async buscarParticipante(participanteId, executor = connection, bloquear = false) {
        let query = executor('comanda_participantes')
            .where({ id: participanteId, ativo: true });

        if (bloquear) query = query.forUpdate();

        return query.first();
    }

    async buscarTitularNome(comanda, executor = connection) {
        if (!comanda) return null;

        const titular = await executor('comanda_participantes')
            .select('nome')
            .where({ comanda_id: comanda.id, titular: true, ativo: true })
            .orderBy('id', 'asc')
            .first();

        return titular?.nome || comanda.cliente_nome || 'Cliente';
    }

    async garantirLojaAberta(executor = connection) {
        const status = await statusLojaService.buscarRegistro(executor);

        if (!status.esta_aberta) {
            lancarErro(
                'O estabelecimento está fechado no momento. Novos pedidos não podem ser realizados.',
                403
            );
        }

        return status;
    }

    async carregarSessaoPorToken(tokenSessao, executor = connection, bloquear = false) {
        const tokenHash = hashToken(tokenSessao);

        let query = executor('sessoes_publicas as sp')
            .join('mesas as m', 'sp.mesa_id', 'm.id')
            .select(
                'sp.*',
                'm.numero as numero_mesa',
                'm.status as status_mesa',
                'm.qr_token',
                'm.deletado_em as mesa_deletado_em'
            )
            .where('sp.token_hash', tokenHash);

        if (bloquear) query = query.forUpdate();

        const sessao = await query.first();

        if (!sessao) {
            lancarErro('Sessão pública inválida. Escaneie novamente o QR Code da mesa.', 401);
        }

        if (sessao.revogado_em || sessaoExpirada(sessao)) {
            lancarErro('Sessão encerrada. Escaneie novamente o QR Code da mesa para continuar.', 410);
        }

        if (
            sessao.mesa_deletado_em ||
            !sessao.qr_token ||
            hashToken(sessao.qr_token) !== sessao.qr_token_hash
        ) {
            lancarErro('O QR Code desta sessão não é mais válido. Escaneie novamente.', 410);
        }

        sessao.comanda = null;
        sessao.participante = null;

        if (sessao.comanda_id) {
            const comanda = await executor('comandas')
                .where({ id: sessao.comanda_id })
                .whereNull('deletado_em')
                .first();

            if (!comanda || ['Paga', 'Cancelada'].includes(comanda.status)) {
                lancarErro('Sessão encerrada. Escaneie novamente o QR Code da mesa para continuar.', 410);
            }

            const participante = sessao.participante_id
                ? await this.buscarParticipante(sessao.participante_id, executor)
                : null;

            if (!participante || participante.comanda_id !== comanda.id) {
                lancarErro('Participante não está mais ativo nesta comanda.', 410);
            }

            sessao.comanda = comanda;
            sessao.participante = participante;
        }

        return sessao;
    }

    formatarSessao(sessao) {
        return {
            nome: sessao.nome,
            mesa: {
                numero: sessao.numero_mesa,
                status: sessao.status_mesa
            },
            participante: sessao.participante
                ? {
                    nome: sessao.participante.nome,
                    titular: sessao.participante.titular
                }
                : null,
            comanda: sessao.comanda
                ? {
                    status: sessao.comanda.status,
                    valor_total: Number(sessao.comanda.valor_total || 0)
                }
                : null
        };
    }

    async obterEstabelecimento() {
        const [empresa, loja] = await Promise.all([
            connection('dados_empresa')
                .select(
                    'nome',
                    'contato',
                    'endereco',
                    'descricao_publica',
                    'logo_url',
                    'capa_url',
                    'whatsapp',
                    'horarios',
                    'mensagem_fechado'
                )
                .where({ id: 1 })
                .first(),
            statusLojaService.buscarPublico()
        ]);

        return {
            nome: empresa?.nome || process.env.NOME_ESTABELECIMENTO || 'Lanchonete',
            descricao: empresa?.descricao_publica || null,
            logo_url: empresa?.logo_url || null,
            capa_url: empresa?.capa_url || null,
            telefone: empresa?.contato || null,
            whatsapp: empresa?.whatsapp || empresa?.contato || null,
            endereco: empresa?.endereco || null,
            horarios: empresa?.horarios || null,
            mensagem_fechado: empresa?.mensagem_fechado || 'No momento não estamos recebendo novos pedidos.',
            loja
        };
    }

    async obterMesa(qrToken) {
        const mesa = await this.buscarMesaPorQr(qrToken);
        const [comanda, loja] = await Promise.all([
            this.buscarComandaAtiva(mesa.id),
            statusLojaService.buscarPublico()
        ]);

        let estado = 'indisponivel';
        let titularNome = null;
        let mensagem = null;

        if (!comanda && mesa.status === 'Livre') {
            estado = 'livre';
        } else if (comanda?.status === 'Aberta') {
            estado = 'ocupada';
            titularNome = await this.buscarTitularNome(comanda);
        } else if (comanda?.status === 'Aguardando Pagamento') {
            estado = 'fechando';
            titularNome = await this.buscarTitularNome(comanda);
            mensagem = 'Esta mesa já solicitou a conta. Se precisar de ajuda, chame um funcionário.';
        } else {
            mensagem = 'A situação desta mesa precisa ser verificada por um funcionário.';
        }

        return {
            mesa: {
                numero: mesa.numero,
                status: mesa.status,
                estado
            },
            comanda: comanda
                ? {
                    status: comanda.status,
                    titular_nome: titularNome
                }
                : null,
            loja,
            mensagem
        };
    }

    async criarSessao({ qr_token, nome, acompanhado }) {
        const nomeNormalizado = validarNomePublico(nome);
        const trx = await connection.transaction();

        try {
            const mesa = await this.buscarMesaPorQr(qr_token, trx, true);
            const comanda = await this.buscarComandaAtiva(mesa.id, trx, true);

            let participante = null;

            if (comanda?.status === 'Aguardando Pagamento') {
                lancarErro(
                    'Esta mesa já solicitou a conta. Chame um funcionário se precisar de ajuda.',
                    409
                );
            }

            if (comanda?.status === 'Aberta') {
                if (acompanhado !== true) {
                    lancarErro(
                        'Confirme que você está acompanhado do titular desta mesa antes de continuar.',
                        409
                    );
                }

                [participante] = await trx('comanda_participantes')
                    .insert({
                        comanda_id: comanda.id,
                        nome: nomeNormalizado,
                        titular: false,
                        ativo: true
                    })
                    .returning('*');
            } else if (mesa.status !== 'Livre') {
                lancarErro(
                    'Esta mesa não está disponível para iniciar uma nova sessão. Chame um funcionário.',
                    409
                );
            }

            const tokenSessao = crypto.randomBytes(32).toString('hex');
            const [sessao] = await trx('sessoes_publicas')
                .insert({
                    token_hash: hashToken(tokenSessao),
                    qr_token_hash: hashToken(mesa.qr_token),
                    mesa_id: mesa.id,
                    comanda_id: comanda?.id || null,
                    participante_id: participante?.id || null,
                    nome: nomeNormalizado,
                    acompanhamento_confirmado: Boolean(comanda && acompanhado === true),
                    expira_em: expiracaoNovaSessao()
                })
                .returning('*');

            await trx.commit();

            return {
                token: tokenSessao,
                sessao: {
                    nome: sessao.nome,
                    mesa: {
                        numero: mesa.numero,
                        status: mesa.status
                    },
                    participante: participante
                        ? {
                            nome: participante.nome,
                            titular: participante.titular
                        }
                        : null,
                    comanda: comanda
                        ? {
                            status: comanda.status,
                            valor_total: Number(comanda.valor_total || 0)
                        }
                        : null
                }
            };
        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }

    async validarSessao(tokenSessao) {
        return this.carregarSessaoPorToken(tokenSessao);
    }

    async obterSessaoAtual(sessao) {
        return this.formatarSessao(sessao);
    }

    async listarCardapio(sessao) {
        const [loja, produtos] = await Promise.all([
            statusLojaService.buscarPublico(),
            connection('produtos as p')
                .join('categorias_produtos as c', 'p.categoria_produtos_id', 'c.id')
                .select(
                    'p.id',
                    'p.nome',
                    'p.descricao',
                    'p.preco',
                    'c.id as categoria_id',
                    'c.nome as categoria_nome',
                    'c.descricao as categoria_descricao'
                )
                .where('p.ativo', true)
                .where('c.ativo', true)
                .where('p.preco', '>', 0)
                .whereNull('p.deletado_em')
                .whereNull('c.deletado_em')
                .modify(filtrarDisponiveisEstoque)
                .orderBy('c.nome', 'asc')
                .orderBy('p.nome', 'asc')
        ]);

        const categoriasMap = new Map();

        for (const produto of produtos) {
            if (!categoriasMap.has(produto.categoria_id)) {
                categoriasMap.set(produto.categoria_id, {
                    id: produto.categoria_id,
                    nome: produto.categoria_nome,
                    descricao: produto.categoria_descricao,
                    produtos: []
                });
            }

            categoriasMap.get(produto.categoria_id).produtos.push({
                id: produto.id,
                nome: produto.nome,
                descricao: produto.descricao,
                preco: Number(produto.preco)
            });
        }

        return {
            mesa: {
                numero: sessao.numero_mesa,
                status: sessao.status_mesa
            },
            loja,
            categorias: [...categoriasMap.values()]
        };
    }

    async buscarPedidoPorId(pedidoId, executor = connection) {
        return pedidosService.buscarPedidoPorId(pedidoId, executor);
    }

    async listarMeusPedidos(sessao) {
        if (!sessao.participante_id || !sessao.comanda_id) {
            return [];
        }

        const pedidos = await connection('pedidos as pe')
            .join('comanda_participantes as cp', 'pe.participante_id', 'cp.id')
            .select(
                'pe.id',
                'pe.criado_em',
                'cp.nome as solicitante_nome'
            )
            .where({
                'pe.comanda_id': sessao.comanda_id,
                'pe.participante_id': sessao.participante_id
            })
            .orderBy('pe.criado_em', 'desc');

        if (!pedidos.length) return [];

        const pedidoIds = pedidos.map((pedido) => pedido.id);
        const itens = await connection('itens_comanda as ic')
            .leftJoin('produtos as p', 'ic.produto_id', 'p.id')
            .select(
                'ic.id',
                'ic.pedido_id',
                'ic.quantidade',
                'ic.preco_unitario',
                'ic.observacao',
                'ic.status_pedido',
                'ic.produto_nome_snapshot',
                'p.nome as produto_nome_atual'
            )
            .whereIn('ic.pedido_id', pedidoIds)
            .whereNull('ic.deletado_em')
            .orderBy('ic.id', 'asc');

        const itensPorPedido = new Map();

        for (const item of itens) {
            if (!itensPorPedido.has(item.pedido_id)) {
                itensPorPedido.set(item.pedido_id, []);
            }

            itensPorPedido.get(item.pedido_id).push({
                id: item.id,
                produto_nome: item.produto_nome_snapshot || item.produto_nome_atual || 'Produto',
                quantidade: item.quantidade,
                preco_unitario: Number(item.preco_unitario),
                observacao: item.observacao,
                status: item.status_pedido
            });
        }

        return pedidos.map((pedido) => {
            const itensPedido = itensPorPedido.get(pedido.id) || [];

            return {
                id: pedido.id,
                criado_em: pedido.criado_em,
                solicitante_nome: pedido.solicitante_nome,
                status: agruparStatusPedido(itensPedido.map((item) => item.status)),
                total: itensPedido.reduce(
                    (total, item) => total + item.preco_unitario * item.quantidade,
                    0
                ),
                itens: itensPedido
            };
        });
    }

    async resumoComanda(sessao) {
        if (!sessao.comanda_id) {
            const comandaOutraSessao = await this.buscarComandaAtiva(sessao.mesa_id);

            return {
                existe: false,
                status: null,
                valor_total: 0,
                pode_pedir: !comandaOutraSessao && sessao.status_mesa === 'Livre',
                pode_solicitar_conta: false,
                requer_confirmacao_acompanhamento: Boolean(comandaOutraSessao)
            };
        }

        const comanda = await connection('comandas')
            .where({ id: sessao.comanda_id })
            .whereNull('deletado_em')
            .first();

        if (!comanda || ['Paga', 'Cancelada'].includes(comanda.status)) {
            lancarErro('Sessão encerrada. Escaneie novamente o QR Code da mesa para continuar.', 410);
        }

        const valorTotal = Number(comanda.valor_total || 0);

        return {
            existe: true,
            status: comanda.status,
            valor_total: valorTotal,
            pode_pedir: comanda.status === 'Aberta',
            pode_solicitar_conta: comanda.status === 'Aberta' && valorTotal > 0,
            requer_confirmacao_acompanhamento: false
        };
    }

    async finalizarPedido(sessaoMiddleware, { itens, idempotency_key }, contextoReq = {}) {
        const itensNormalizados = validarItensPedido(itens);
        const chaveIdempotencia = validarIdempotencyKey(idempotency_key);
        const trx = await connection.transaction();

        let pedidoId = null;
        let repetido = false;
        let comandaId = null;
        let solicitanteNome = sessaoMiddleware.nome;

        try {
            const sessao = await trx('sessoes_publicas')
                .where({ id: sessaoMiddleware.id })
                .forUpdate()
                .first();

            if (!sessao || sessao.revogado_em || sessaoExpirada(sessao)) {
                lancarErro('Sessão encerrada. Escaneie novamente o QR Code da mesa para continuar.', 410);
            }

            const mesa = await trx('mesas')
                .where({ id: sessao.mesa_id })
                .whereNull('deletado_em')
                .forUpdate()
                .first();

            if (
                !mesa ||
                !mesa.qr_token ||
                hashToken(mesa.qr_token) !== sessao.qr_token_hash
            ) {
                lancarErro('O QR Code desta sessão não é mais válido. Escaneie novamente.', 410);
            }

            const pedidoExistente = await pedidosService.buscarReplayNoContexto(trx, {
                ator: { tipo: 'publico', sessao_publica_id: sessao.id,
                    participante_id: sessao.participante_id, nome: sessao.nome },
                comanda_id: sessao.comanda_id,
                itens: itensNormalizados,
                idempotency_key: chaveIdempotencia
            });

            if (pedidoExistente) {
                pedidoId = pedidoExistente.pedido_id;
                repetido = true;
                await trx.commit();

                return {
                    pedido: await this.buscarPedidoPorId(pedidoId),
                    repetido
                };
            }

            await this.garantirLojaAberta(trx);

            let comanda = await this.buscarComandaAtiva(mesa.id, trx, true);
            let participante = null;

            if (sessao.comanda_id) {
                if (!comanda || comanda.id !== sessao.comanda_id) {
                    lancarErro('A comanda desta sessão não está mais disponível.', 410);
                }

                if (comanda.status !== 'Aberta') {
                    lancarErro('A conta desta mesa já foi solicitada. Novos pedidos estão bloqueados.', 409);
                }

                participante = sessao.participante_id
                    ? await this.buscarParticipante(sessao.participante_id, trx, true)
                    : null;

                if (!participante || participante.comanda_id !== comanda.id) {
                    lancarErro('Participante inválido para esta comanda.', 410);
                }
            } else {
                if (comanda) {
                    lancarErro(
                        'Esta mesa passou a ter uma comanda ativa. Volte à confirmação da mesa e informe se vocês estão acompanhados.',
                        409
                    );
                }

                if (mesa.status !== 'Livre') {
                    lancarErro('Esta mesa não está livre para iniciar uma comanda.', 409);
                }

                const caixa = await trx('caixas')
                    .where({ status: 'Aberto' })
                    .forUpdate()
                    .first();

                if (!caixa) {
                    lancarErro('Não é possível iniciar pedidos porque não existe caixa aberto.', 403);
                }

                [comanda] = await trx('comandas')
                    .insert({
                        mesa_id: mesa.id,
                        caixa_id: caixa.id,
                        cliente_nome: sessao.nome,
                        status: 'Aberta',
                        valor_total: 0,
                        ultima_interacao_em: trx.fn.now()
                    })
                    .returning('*');

                [participante] = await trx('comanda_participantes')
                    .insert({
                        comanda_id: comanda.id,
                        nome: sessao.nome,
                        titular: true,
                        ativo: true
                    })
                    .returning('*');

                await trx('sessoes_publicas')
                    .where({ id: sessao.id })
                    .update({
                        comanda_id: comanda.id,
                        participante_id: participante.id,
                        expira_em: expiracaoNovaSessao()
                    });

                await trx('mesas')
                    .where({ id: mesa.id })
                    .update({ status: 'Ocupada' });
            }

            const resultado = await pedidosService.persistirNoContexto(trx, {
                ator: {
                    tipo: 'publico',
                    sessao_publica_id: sessao.id,
                    participante_id: participante.id,
                    nome: participante.nome
                },
                comanda_id: comanda.id,
                itens: itensNormalizados,
                idempotency_key: chaveIdempotencia,
                contextoReq
            });

            pedidoId = resultado.pedido_id;
            repetido = resultado.repetido;
            comandaId = comanda.id;
            solicitanteNome = participante.nome;

            await trx.commit();

            await executarNotificacaoPosCommit(
                () => notificacoesService.notificarNovoPedido(resultado)
            );

            emitirPedidoConfirmado(resultado, emitir, {
                motivo: 'pedido_publico_criado',
                mesa_numero: mesa.numero,
                solicitante_nome: solicitanteNome,
                publico: {
                    sala: salaPublicaMesa(mesa.id),
                    motivo: 'pedido_publico_criado'
                }
            });

            return {
                pedido: await this.buscarPedidoPorId(pedidoId),
                repetido
            };
        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }

    async solicitarConta(sessaoMiddleware, contextoReq = {}) {
        if (!sessaoMiddleware.comanda_id) {
            lancarErro('Ainda não existe comanda para esta sessão.', 400);
        }

        const trx = await connection.transaction();

        try {
            const sessao = await trx('sessoes_publicas')
                .where({ id: sessaoMiddleware.id })
                .forUpdate()
                .first();

            if (!sessao || sessao.revogado_em || sessaoExpirada(sessao)) {
                lancarErro('Sessão encerrada. Escaneie novamente o QR Code da mesa para continuar.', 410);
            }

            const comanda = await trx('comandas')
                .where({ id: sessao.comanda_id })
                .whereNull('deletado_em')
                .forUpdate()
                .first();

            if (!comanda || ['Paga', 'Cancelada'].includes(comanda.status)) {
                lancarErro('Esta comanda já foi encerrada.', 410);
            }

            if (comanda.status === 'Aguardando Pagamento') {
                await trx.commit();
                return this.resumoComanda(sessaoMiddleware);
            }

            if (comanda.status !== 'Aberta') {
                lancarErro(`Não é possível solicitar a conta com a comanda ${comanda.status}.`, 400);
            }

            if (Number(comanda.valor_total || 0) <= 0) {
                lancarErro('Não é possível solicitar a conta de uma comanda sem consumo.', 400);
            }

            await trx('comandas')
                .where({ id: comanda.id })
                .update({ status: 'Aguardando Pagamento' });

            await trx('mesas')
                .where({ id: comanda.mesa_id })
                .update({ status: 'Fechando' });

            await trx('logs').insert({
                tipo: 'ACAO',
                usuario_id: null,
                metodo: contextoReq.reqMethod || 'POST',
                endpoint: contextoReq.reqUrl || '/api/publico/comanda/solicitar-conta',
                acao: 'PUBLICO.COMANDA.SOLICITAR_CONTA',
                descricao: `Conta solicitada pela sessão pública da Comanda ${comanda.id}.`,
                payload: JSON.stringify({
                    dados: {
                        comanda_id: comanda.id,
                        mesa_id: comanda.mesa_id,
                        participante_id: sessao.participante_id
                    },
                    contexto: {
                        ip: contextoReq.ip
                    }
                })
            });

            await trx.commit();

            await executarNotificacaoPosCommit(
                () => notificacoesService.notificarContaSolicitada({
                    id: comanda.id,
                    mesa_id: comanda.mesa_id
                })
            );

            emitir('comandas', 'comanda_atualizada', {
                id: Number(comanda.id),
                motivo: 'conta_solicitada_cliente'
            });

            emitir('mesas', 'mesas_lista_atualizada', {});

            emitirPublicoAtualizado(
                comanda.mesa_id,
                'conta_solicitada_cliente',
                { comanda_id: Number(comanda.id) }
            );

            return this.resumoComanda(sessaoMiddleware);
        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }
}

export default new PublicoService();
