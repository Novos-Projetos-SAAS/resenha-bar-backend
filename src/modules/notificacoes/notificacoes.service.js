import lancarErro from '../../utils/error.utils.js';
import { PERMISSOES_POR_TIPO, PREFERENCIAS_PADRAO, TIPOS_NOTIFICACAO } from './notificacoes.constants.js';
import repositoryPadrao from './notificacoes.repository.js';
import realtimePadrao from './notificacoes.realtime.js';

const CAMPOS_PREFERENCIAS = ['notificacoes_ativas', 'mostrar_badge', 'mostrar_toast', 'tocar_som'];
const ESTADOS = new Set(['todas', 'nao_lidas', 'pendentes', 'resolvidas']);
const TIPOS = new Set(Object.values(TIPOS_NOTIFICACAO));

function normalizarId(valor, nome, obrigatorio = false) {
    if (valor == null && !obrigatorio) return null;

    const id = Number(valor);
    if (!Number.isInteger(id) || id <= 0) lancarErro(`${nome} inválido.`, 400);
    return id;
}

function normalizarChaveLogica(entrada) {
    const pedidoId = normalizarId(entrada.pedidoId, 'Pedido', [
        TIPOS_NOTIFICACAO.NOVO_PEDIDO,
        TIPOS_NOTIFICACAO.PEDIDO_PRONTO
    ].includes(entrada.tipo));
    const comandaId = normalizarId(
        entrada.comandaId,
        'Comanda',
        entrada.tipo === TIPOS_NOTIFICACAO.CONTA_SOLICITADA
    );
    const mesaId = normalizarId(entrada.mesaId, 'Mesa');

    return { ...entrada, pedidoId, comandaId, mesaId };
}

function normalizarTexto(valor, nome) {
    if (typeof valor !== 'string' || !valor.trim()) lancarErro(`${nome} é obrigatório.`, 400);
    return valor.trim();
}

function normalizarEntrada(entrada) {
    return {
        tipo: entrada.tipo,
        pedido_id: entrada.pedidoId,
        comanda_id: entrada.comandaId,
        mesa_id: entrada.mesaId,
        titulo: normalizarTexto(entrada.titulo, 'Título'),
        mensagem: normalizarTexto(entrada.mensagem, 'Mensagem'),
        dados: entrada.dados ?? null
    };
}

function normalizarFiltros(entrada = {}) {
    const estado = entrada.estado ?? 'todas';
    const tipo = entrada.tipo ?? null;
    if (!ESTADOS.has(estado) || (tipo !== null && !TIPOS.has(tipo))) {
        lancarErro('Filtros de notificação inválidos.', 400);
    }

    const pagina = normalizarPagina(entrada.pagina);
    const limite = Math.min(Math.max(Number(entrada.limite) || 20, 1), 100);
    return { estado, tipo, pagina, limite };
}

function normalizarPagina(valor) {
    if (valor == null || valor === '') return 1;
    const pagina = Number(valor);
    if (!Number.isInteger(pagina) || pagina <= 0) lancarErro('Página inválida.', 400);
    return pagina;
}

function preferenciasEfetivas(preferencias) {
    return Object.fromEntries(CAMPOS_PREFERENCIAS.map(campo => [campo, preferencias?.[campo] ?? PREFERENCIAS_PADRAO[campo]]));
}

function normalizarPreferencias(entrada) {
    if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) {
        lancarErro('Preferências de notificação inválidas.', 400);
    }
    for (const [campo, valor] of Object.entries(entrada)) {
        if (!CAMPOS_PREFERENCIAS.includes(campo) || typeof valor !== 'boolean') {
            lancarErro('Preferências de notificação inválidas.', 400);
        }
    }
    return entrada;
}

export async function executarNotificacaoPosCommit(callback, logger = console) {
    try {
        await callback();
    } catch (error) {
        try {
            logger?.warn?.('Falha pós-commit na Central de Notificações:', error?.message || error);
        } catch {
            // A observabilidade nunca pode reverter uma ação já confirmada.
        }
    }
}

export class NotificacoesService {
    constructor({ repository = repositoryPadrao, connection = null, realtime = realtimePadrao, logger = console } = {}) {
        this.repository = repository;
        this.connection = connection;
        this.realtime = realtime;
        this.logger = logger;
    }

    async obterConexao() {
        if (this.connection) return this.connection;
        const { default: connection } = await import('../../database/connection.js');
        this.connection = connection;
        return connection;
    }

    async emitirRealtime(metodo, ...args) {
        if (!this.realtime?.[metodo]) return;
        try {
            await this.realtime[metodo](...args);
        } catch (error) {
            this.logger?.warn?.(`Não foi possível emitir ${metodo} em tempo real:`, error?.message || error);
        }
    }

    async coordenarChaveLogica(connection, chave, callback) {
        const executar = async executor => {
            await this.repository.adquirirBloqueioChaveLogica?.(executor, chave);
            return callback(executor);
        };
        if (typeof connection?.transaction !== 'function') return executar(connection);
        return connection.transaction(executar);
    }

    async criarEvento(entrada) {
        const permissoes = PERMISSOES_POR_TIPO[entrada?.tipo];
        if (!permissoes) lancarErro(`Tipo de notificação inválido: ${entrada?.tipo}`, 400);

        const chave = normalizarChaveLogica(entrada);
        const connection = await this.obterConexao();
        const existente = await this.repository.buscarPorChaveLogica(connection, chave);
        if (existente) return existente;

        let resultado;
        try {
            resultado = await this.coordenarChaveLogica(connection, chave, async trx => {
                const existenteNaTransacao = await this.repository.buscarPorChaveLogica(trx, chave);
                if (existenteNaTransacao) return { notificacao: existenteNaTransacao, criada: false };

                const destinatarios = await this.repository.buscarDestinatariosPorPermissoes(trx, permissoes);
                const notificacao = await this.repository.criarNotificacao(trx, normalizarEntrada(chave));
                await this.repository.materializarDestinatarios(trx, notificacao.id, destinatarios);
                const resolvida = await this.repository.eventoEstaResolvido?.(trx, chave)
                    ? await this.repository.resolverPorChaveLogica(trx, chave)
                    : null;
                return {
                    notificacao: { ...(resolvida || notificacao), destinatarios },
                    criada: true
                };
            });
        } catch (error) {
            if (error?.code !== '23505') throw error;
            resultado = {
                notificacao: await this.repository.buscarPorChaveLogica(connection, chave),
                criada: false
            };
        }

        if (resultado?.criada && resultado.notificacao) {
            await this.emitirRealtime('emitirNova', resultado.notificacao);
        }

        return resultado?.notificacao || null;
    }

    async resolverEvento(entrada) {
        if (!TIPOS.has(entrada?.tipo)) lancarErro(`Tipo de notificação inválido: ${entrada?.tipo}`, 400);
        const chave = [TIPOS_NOTIFICACAO.NOVO_PEDIDO, TIPOS_NOTIFICACAO.PEDIDO_PRONTO].includes(entrada.tipo)
            ? { tipo: entrada.tipo, pedidoId: normalizarId(entrada.pedidoId, 'Pedido', true) }
            : { tipo: entrada.tipo, comandaId: normalizarId(entrada.comandaId, 'Comanda', true) };
        const connection = await this.obterConexao();
        const resolvida = await this.coordenarChaveLogica(connection, chave, async trx => {
            const notificacaoResolvida = await this.repository.resolverPorChaveLogica(trx, chave);
            if (!notificacaoResolvida) return null;
            const destinatarios = await this.repository.listarDestinatariosDaNotificacao(trx, notificacaoResolvida.id);
            return { ...notificacaoResolvida, destinatarios };
        });
        if (!resolvida) return null;

        await this.emitirRealtime('emitirResolucao', resolvida);
        return resolvida;
    }

    async notificarNovoPedido(resultadoPedido) {
        const pedidoId = normalizarId(resultadoPedido?.pedido_id, 'Pedido', true);
        const connection = await this.obterConexao();
        const contexto = await this.repository.obterContextoPedido(connection, pedidoId);
        const comanda = resultadoPedido?.comanda || {};
        const comandaId = contexto?.comanda_id ?? comanda.id;
        const mesaId = contexto?.mesa_id ?? comanda.mesa_id;
        const quantidadeItens = contexto?.quantidadeItens ?? (Array.isArray(resultadoPedido?.itens) ? resultadoPedido.itens.length : 0);
        const numeroMesa = contexto?.numero_mesa ?? comanda.numero_mesa ?? mesaId;

        return this.criarEvento({
            tipo: TIPOS_NOTIFICACAO.NOVO_PEDIDO,
            pedidoId,
            comandaId,
            mesaId,
            titulo: 'Novo pedido',
            mensagem: `Mesa ${numeroMesa} · ${quantidadeItens} ${quantidadeItens === 1 ? 'item' : 'itens'}`,
            dados: { quantidade_itens: quantidadeItens }
        });
    }

    async avaliarPedidoAposMudanca(pedidoId) {
        const pedidoNormalizado = normalizarId(pedidoId, 'Pedido', true);
        const connection = await this.obterConexao();
        const contexto = await this.repository.obterContextoPedido(connection, pedidoNormalizado);
        if (!contexto) return null;

        const status = contexto.statusAtivos || [];
        if (status.some(item => ['Preparando', 'Pronto', 'Entregue'].includes(item))) {
            await this.resolverEvento({ tipo: TIPOS_NOTIFICACAO.NOVO_PEDIDO, pedidoId: pedidoNormalizado });
        }

        if (status.length > 0 && status.every(item => !['Pendente', 'Preparando'].includes(item))) {
            await this.criarEvento({
                tipo: TIPOS_NOTIFICACAO.PEDIDO_PRONTO,
                pedidoId: pedidoNormalizado,
                comandaId: contexto.comanda_id,
                mesaId: contexto.mesa_id,
                titulo: 'Pedido pronto',
                mensagem: `Mesa ${contexto.numero_mesa} · pedido pronto para entrega`,
                dados: { quantidade_itens: contexto.quantidadeItens }
            });
        }

        if (status.length > 0 && status.every(item => item === 'Entregue')) {
            await this.resolverEvento({ tipo: TIPOS_NOTIFICACAO.PEDIDO_PRONTO, pedidoId: pedidoNormalizado });
        }
        return contexto;
    }

    async notificarContaSolicitada(comanda) {
        const comandaId = normalizarId(comanda?.id, 'Comanda', true);
        const connection = await this.obterConexao();
        const contexto = await this.repository.obterContextoComanda(connection, comandaId);
        const mesaId = contexto?.mesa_id ?? comanda.mesa_id;
        const numeroMesa = contexto?.numero_mesa ?? comanda.numero_mesa ?? mesaId;

        return this.criarEvento({
            tipo: TIPOS_NOTIFICACAO.CONTA_SOLICITADA,
            comandaId,
            mesaId,
            titulo: 'Conta solicitada',
            mensagem: `Mesa ${numeroMesa} · conta solicitada`,
            dados: null
        });
    }

    async resolverContaSolicitada(comandaId) {
        return this.resolverEvento({
            tipo: TIPOS_NOTIFICACAO.CONTA_SOLICITADA,
            comandaId: normalizarId(comandaId, 'Comanda', true)
        });
    }

    async listarDoUsuario(usuarioId, filtros) {
        const connection = await this.obterConexao();
        return this.repository.listarDoUsuario(
            connection,
            normalizarId(usuarioId, 'Usuário', true),
            normalizarFiltros(filtros)
        );
    }

    async obterResumo(usuarioId) {
        const connection = await this.obterConexao();
        const resumo = await this.repository.obterResumo(connection, normalizarId(usuarioId, 'Usuário', true));
        return { nao_lidas_pendentes: Number(resumo?.total || 0) };
    }

    async marcarLida(usuarioId, notificacaoId) {
        const connection = await this.obterConexao();
        const usuarioNormalizado = normalizarId(usuarioId, 'Usuário', true);
        const relacao = await this.repository.marcarLida(
            connection,
            usuarioNormalizado,
            normalizarId(notificacaoId, 'Notificação', true)
        );
        if (!relacao) lancarErro('Notificação não encontrada.', 404);
        await this.emitirRealtime('emitirLeitura', usuarioNormalizado, relacao);
        return relacao;
    }

    async marcarTodasLidas(usuarioId) {
        const connection = await this.obterConexao();
        const usuarioNormalizado = normalizarId(usuarioId, 'Usuário', true);
        const relacoesAtualizadas = await this.repository.marcarTodasLidas(connection, usuarioNormalizado);
        const atualizadas = relacoesAtualizadas.length;
        await this.emitirRealtime('emitirLeitura', usuarioNormalizado, {
            todas: true,
            atualizadas,
            notificacoes: relacoesAtualizadas
        });
        return atualizadas;
    }

    async obterPreferencias(usuarioId) {
        const connection = await this.obterConexao();
        const preferencias = await this.repository.obterPreferencias(connection, normalizarId(usuarioId, 'Usuário', true));
        return preferenciasEfetivas(preferencias);
    }

    async salvarPreferencias(usuarioId, entrada) {
        const preferenciasRecebidas = normalizarPreferencias(entrada);
        const usuarioNormalizado = normalizarId(usuarioId, 'Usuário', true);
        const connection = await this.obterConexao();
        const preferencias = await this.repository.salvarPreferencias(connection, usuarioNormalizado, preferenciasRecebidas);
        const preferenciasEfetivasSalvas = preferenciasEfetivas(preferencias);
        await this.emitirRealtime('emitirPreferencias', usuarioNormalizado, preferenciasEfetivasSalvas);
        return preferenciasEfetivasSalvas;
    }
}

export { normalizarEntrada, normalizarFiltros };
export default new NotificacoesService();
