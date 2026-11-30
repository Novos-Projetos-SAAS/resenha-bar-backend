import repositoryPadrao from './pedidos.repository.js';
import { normalizarItensPedido, validarIdempotencyKey, calcularRequestHash } from './pedidos.utils.js';
import lancarErro from '../../utils/error.utils.js';
import { emitirPedidoConfirmado } from './pedidos.realtime.js';
import notificacoesPadrao, { executarNotificacaoPosCommit } from '../notificacoes/notificacoes.service.js';

function agruparStatusPedido(statusItens = []) {
    if (!statusItens.length) return 'Pendente';
    if (statusItens.every(status => status === 'Entregue')) return 'Entregue';
    if (statusItens.every(status => ['Pronto', 'Entregue'].includes(status))) return 'Pronto';
    if (statusItens.some(status => ['Preparando', 'Pronto', 'Entregue'].includes(status))) return 'Preparando';
    return 'Pendente';
}

function normalizarComandaId(valor) {
    const comandaId = Number(valor);
    if (!Number.isInteger(comandaId) || comandaId <= 0) {
        lancarErro('Comanda inválida.', 400);
    }
    return comandaId;
}

export class PedidosService {
    constructor({ repository = repositoryPadrao, connection = null, emitir = null, notificacoes = notificacoesPadrao, logger = console } = {}) {
        this.repository = repository;
        this.connection = connection;
        this.emitir = emitir || connection?.emitir || null;
        this.notificacoes = notificacoes;
        this.logger = logger;
    }

    async buscarPedidoPorId(pedidoId, executor = null) {
        const consulta = executor || this.connection || (await import('../../database/connection.js')).default;
        const pedido = await this.repository.buscarPedidoPorId(consulta, pedidoId);
        if (!pedido) lancarErro('Pedido não encontrado.', 404);

        const itens = await this.repository.listarItensPorPedido(consulta, pedido.id);
        const itensFormatados = itens.map(item => ({
            id: item.id,
            produto_nome: item.produto_nome_snapshot || item.produto_nome_atual || 'Produto',
            quantidade: item.quantidade,
            preco_unitario: Number(item.preco_unitario),
            observacao: item.observacao,
            status: item.status_pedido
        }));

        return {
            id: pedido.id,
            criado_em: pedido.criado_em,
            solicitante_nome: pedido.solicitante_nome,
            status: agruparStatusPedido(itensFormatados.map(item => item.status)),
            total: itensFormatados.reduce((total, item) => total + item.preco_unitario * item.quantidade, 0),
            itens: itensFormatados
        };
    }

    async criarAdmin(usuarioId, { comanda_id, idempotency_key, itens }, contextoReq = {}) {
        const usuario_id = Number(usuarioId);
        if (!Number.isInteger(usuario_id) || usuario_id <= 0) {
            lancarErro('Usuário autenticado inválido.', 400);
        }
        const comandaId = normalizarComandaId(comanda_id);
        const itensSemAutoriaOuPreco = Array.isArray(itens)
            ? itens.map(item => ({
                produto_id: item?.produto_id,
                quantidade: item?.quantidade,
                observacao: item?.observacao
            }))
            : itens;

        const connection = this.connection || (await import('../../database/connection.js')).default;
        const trx = await connection.transaction();
        try {
            const resultado = await this.persistirNoContexto(trx, {
                comanda_id: comandaId,
                idempotency_key,
                itens: itensSemAutoriaOuPreco,
                ator: { tipo: 'admin', usuario_id },
                contextoReq
            });
            await trx.commit();
            if (!resultado.repetido) {
                await executarNotificacaoPosCommit(
                    () => this.notificacoes.notificarNovoPedido(resultado),
                    this.logger
                );
            }
            if (this.emitir) {
                emitirPedidoConfirmado(resultado, this.emitir, { motivo: 'pedido_admin_criado' });
            } else {
                try {
                    const { getIO } = await import('../../socket.js');
                    emitirPedidoConfirmado(resultado, (sala, evento, payload) => {
                        getIO().to(sala).emit(evento, payload);
                    }, { motivo: 'pedido_admin_criado' });
                } catch {
                    // A confirmação no banco não depende do Socket.IO.
                }
            }
            return resultado;
        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }

    // Permite ao fluxo público reconhecer retries antes das regras para novos pedidos.
    async buscarReplayNoContexto(executor, entrada) {
        const { ator } = entrada;
        const chave = validarIdempotencyKey(entrada.idempotency_key);
        const hash = calcularRequestHash(entrada);
        const escopo = ator.tipo === 'publico'
            ? { sessao_publica_id: ator.sessao_publica_id }
            : { usuario_id: ator.usuario_id };
        const pedido = await this.repository.buscarReplay(executor, escopo, chave);
        if (!pedido) return null;
        if (pedido.request_hash !== hash && !(ator.tipo === 'publico' && pedido.request_hash == null)) {
            lancarErro('Esta chave de idempotência já foi utilizada para outro pedido.', 409);
        }
        return {
            pedido_id: pedido.id, repetido: true, itens: pedido.itens,
            total_pedido: Number(pedido.total_pedido),
            valor_total_comanda: Number(pedido.comanda.valor_total || 0),
            comanda: pedido.comanda, ator
        };
    }

    // O chamador é responsável por iniciar, concluir ou desfazer a transação.
    async persistirNoContexto(executor, entrada) {
        const comandaId = normalizarComandaId(entrada.comanda_id);
        const itens = normalizarItensPedido(entrada.itens);
        const chave = validarIdempotencyKey(entrada.idempotency_key);
        const repetido = await this.buscarReplayNoContexto(executor, {
            ...entrada,
            comanda_id: comandaId
        });
        if (repetido) return repetido;

        const { ator, contextoReq = {} } = entrada;
        const comanda = await this.repository.bloquearComanda(executor, comandaId);
        if (!comanda) lancarErro('Comanda não encontrada.', 404);
        if (comanda.status !== 'Aberta') lancarErro('A comanda não está aberta para novos pedidos.', 409);

        const produtos = await this.repository.listarProdutosDisponiveis(executor, [...new Set(itens.map(item => item.produto_id))]);
        const produtosMap = new Map(produtos.map(produto => [Number(produto.id), produto]));
        const detalhes = itens.flatMap((item, indice) => {
            const produto = produtosMap.get(item.produto_id);
            return !produto || !Number.isFinite(Number(produto.preco)) || Number(produto.preco) <= 0
                ? [{ indice, produto_id: item.produto_id, mensagem: `O produto ${item.produto_id} não está disponível para venda.` }]
                : [];
        });
        if (detalhes.length) {
            const error = new Error(detalhes[0].mensagem);
            error.statusCode = 400;
            error.detalhes = detalhes;
            throw error;
        }

        const publico = ator.tipo === 'publico';
        const pedido = await this.repository.inserirPedido(executor, {
            comanda_id: comanda.id,
            participante_id: publico ? ator.participante_id : null,
            sessao_publica_id: publico ? ator.sessao_publica_id : null,
            usuario_id: publico ? null : ator.usuario_id,
            idempotency_key: chave,
            request_hash: calcularRequestHash({ comanda_id: comanda.id, itens })
        });
        const itensCriados = await this.repository.inserirItens(executor, itens.map(item => {
            const produto = produtosMap.get(item.produto_id);
            return {
                pedido_id: pedido.id, comanda_id: comanda.id, produto_id: produto.id,
                produto_nome_snapshot: produto.nome, quantidade: item.quantidade,
                preco_unitario: produto.preco, observacao: item.observacao,
                origem: publico ? 'Cliente' : 'Garçom', status_pedido: 'Pendente'
            };
        }));
        await this.repository.baixarEstoque(executor, itensCriados, {
            tipo: publico ? 'PEDIDO_QR' : 'PEDIDO_COMANDA',
            usuario_id: publico ? null : ator.usuario_id,
            origem_tipo: 'PEDIDO', referencia: pedido.id
        });
        const totalPedido = await this.repository.calcularTotalPedido(executor, pedido.id);
        const valorTotal = await this.repository.recalcularTotalComanda(executor, comanda.id);
        const identificadorAtor = typeof ator.nome === 'string' && ator.nome.trim()
            ? ator.nome.trim()
            : (publico ? `participante #${ator.participante_id}` : `usuário #${ator.usuario_id}`);
        await this.repository.registrarLog(executor, {
            tipo: 'ACAO', usuario_id: publico ? null : ator.usuario_id,
            metodo: contextoReq.reqMethod || 'POST',
            endpoint: contextoReq.reqUrl || (publico ? '/api/publico/pedidos' : '/api/pedidos'),
            acao: publico ? 'PUBLICO.PEDIDO_CRIAR' : 'PEDIDO.CRIAR',
            descricao: `Pedido ${pedido.id} criado na Comanda ${comanda.id} por ${identificadorAtor}.`,
            payload: JSON.stringify({
                dados: { pedido_id: pedido.id, comanda_id: comanda.id, mesa_id: comanda.mesa_id,
                    participante_id: publico ? ator.participante_id : null, quantidade_itens: itensCriados.length },
                contexto: { ip: contextoReq.ip }
            })
        });
        return {
            pedido_id: pedido.id, repetido: false, itens: itensCriados,
            total_pedido: Number(totalPedido), valor_total_comanda: Number(valorTotal),
            comanda: { ...comanda, valor_total: Number(valorTotal) }, ator
        };
    }
}

export default new PedidosService();
