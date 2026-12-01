import { TIPOS_NOTIFICACAO } from './notificacoes.constants.js';

export class NotificacoesRepository {
    async buscarDestinatariosPorPermissoes(executor, permissoes) {
        const rows = await executor('permissoes_usuarios as pu')
            .join('permissoes as p', 'pu.permissao_id', 'p.id')
            .whereIn('p.nome', permissoes)
            .distinct('pu.usuario_id');
        return rows.map(row => Number(row.usuario_id));
    }

    buscarPorChaveLogica(executor, { tipo, pedidoId, comandaId }) {
        if ([TIPOS_NOTIFICACAO.NOVO_PEDIDO, TIPOS_NOTIFICACAO.PEDIDO_PRONTO].includes(tipo)) {
            return executor('notificacoes').where({ tipo, pedido_id: pedidoId }).first();
        }

        if (tipo === TIPOS_NOTIFICACAO.CONTA_SOLICITADA) {
            return executor('notificacoes').where({ tipo, comanda_id: comandaId }).first();
        }

        return null;
    }

    async adquirirBloqueioChaveLogica(executor, { tipo, pedidoId, comandaId }) {
        const id = pedidoId ?? comandaId;
        await executor.raw(
            'SELECT pg_advisory_xact_lock(hashtextextended(?::text, 0))',
            [`notificacoes:${tipo}:${id}`]
        );
    }

    async eventoEstaResolvido(executor, { tipo, pedidoId, comandaId }) {
        if (tipo === TIPOS_NOTIFICACAO.CONTA_SOLICITADA) {
            const contexto = await this.obterContextoComanda(executor, comandaId);
            return ['Paga', 'Cancelada'].includes(contexto?.status);
        }

        const contexto = await this.obterContextoPedido(executor, pedidoId);
        const status = contexto?.statusAtivos || [];
        if (tipo === TIPOS_NOTIFICACAO.NOVO_PEDIDO) {
            return status.some(item => ['Preparando', 'Pronto', 'Entregue'].includes(item));
        }
        return status.length > 0 && status.every(item => item === 'Entregue');
    }

    async resolverPorChaveLogica(executor, { tipo, pedidoId, comandaId }) {
        const chave = [TIPOS_NOTIFICACAO.NOVO_PEDIDO, TIPOS_NOTIFICACAO.PEDIDO_PRONTO].includes(tipo)
            ? { tipo, pedido_id: pedidoId }
            : tipo === TIPOS_NOTIFICACAO.CONTA_SOLICITADA
                ? { tipo, comanda_id: comandaId }
                : null;
        if (!chave) return null;

        const [notificacao] = await executor('notificacoes')
            .where(chave)
            .whereNull('resolvida_em')
            .update({ resolvida_em: executor.fn.now() })
            .returning('*');
        return notificacao || null;
    }

    async listarDestinatariosDaNotificacao(executor, notificacaoId) {
        const destinatarios = await executor('notificacoes_usuarios')
            .where({ notificacao_id: notificacaoId })
            .select('usuario_id');
        return destinatarios.map(({ usuario_id }) => Number(usuario_id));
    }

    async obterContextoPedido(executor, pedidoId) {
        const pedido = await executor('pedidos as pe')
            .join('comandas as c', 'pe.comanda_id', 'c.id')
            .join('mesas as m', 'c.mesa_id', 'm.id')
            .select('pe.id as pedido_id', 'c.id as comanda_id', 'm.id as mesa_id', 'm.numero as numero_mesa')
            .where('pe.id', pedidoId)
            .first();
        if (!pedido) return null;

        const itens = await executor('itens_comanda')
            .select('status_pedido')
            .where('pedido_id', pedidoId)
            .whereNull('deletado_em');
        return {
            ...pedido,
            statusAtivos: itens.map(item => item.status_pedido),
            quantidadeItens: itens.length
        };
    }

    obterContextoComanda(executor, comandaId) {
        return executor('comandas as c')
            .join('mesas as m', 'c.mesa_id', 'm.id')
            .select('c.id as comanda_id', 'c.status', 'm.id as mesa_id', 'm.numero as numero_mesa')
            .where('c.id', comandaId)
            .first();
    }

    async criarNotificacao(executor, dados) {
        const [notificacao] = await executor('notificacoes').insert(dados).returning('*');
        return notificacao;
    }

    async materializarDestinatarios(executor, notificacaoId, usuarioIds) {
        if (!usuarioIds.length) return;
        await executor('notificacoes_usuarios')
            .insert(usuarioIds.map(usuario_id => ({ notificacao_id: notificacaoId, usuario_id })))
            .onConflict(['notificacao_id', 'usuario_id'])
            .ignore();
    }

    async listarDoUsuario(executor, usuarioId, { estado, tipo, pagina, limite }) {
        const aplicarFiltros = query => {
            query.where('nu.usuario_id', usuarioId)
                .where(q=>q.whereRaw("n.criado_em >= NOW() - INTERVAL '30 days'").orWhere(b=>b.whereNotNull('n.item_estoque_id').whereNull('n.resolvida_em')));

            if (estado === 'nao_lidas') query.whereNull('nu.lida_em');
            if (estado === 'pendentes') query.whereNull('n.resolvida_em');
            if (estado === 'resolvidas') query.whereNotNull('n.resolvida_em');
            if (tipo) query.where('n.tipo', tipo);
        };
        const notificacoesQuery = executor('notificacoes_usuarios as nu')
            .join('notificacoes as n', 'nu.notificacao_id', 'n.id')
            .select(
                'n.id',
                'n.tipo',
                'n.titulo',
                'n.mensagem',
                'n.pedido_id',
                'n.comanda_id',
                'n.mesa_id',
                'n.dados',
                'n.resolvida_em',
                'n.criado_em',
                'nu.lida_em'
            );
        const totalQuery = executor('notificacoes_usuarios as nu')
            .join('notificacoes as n', 'nu.notificacao_id', 'n.id')
            .countDistinct('n.id as total');

        aplicarFiltros(notificacoesQuery);
        aplicarFiltros(totalQuery);

        const [notificacoes, [{ total }]] = await Promise.all([
            notificacoesQuery.orderBy('n.criado_em', 'desc').limit(limite).offset((pagina - 1) * limite),
            totalQuery
        ]);
        const totalRegistros = Number(total || 0);

        return {
            notificacoes,
            paginacao: {
                total_registros: totalRegistros,
                pagina_atual: pagina,
                limite_por_pagina: limite,
                total_paginas: Math.max(Math.ceil(totalRegistros / limite), 1)
            }
        };
    }

    obterResumo(executor, usuarioId) {
        return executor('notificacoes_usuarios as nu')
            .join('notificacoes as n', 'nu.notificacao_id', 'n.id')
            .where('nu.usuario_id', usuarioId)
            .whereNull('nu.lida_em')
            .whereNull('n.resolvida_em')
            .where(q=>q.whereRaw("n.criado_em >= NOW() - INTERVAL '30 days'").orWhere(b=>b.whereNotNull('n.item_estoque_id').whereNull('n.resolvida_em')))
            .countDistinct('n.id as total')
            .first();
    }

    async marcarLida(executor, usuarioId, notificacaoId) {
        const [relacao] = await executor('notificacoes_usuarios')
            .where({ notificacao_id: notificacaoId, usuario_id: usuarioId })
            .update({ lida_em: executor.fn.now() })
            .returning('*');
        return relacao || null;
    }

    async marcarTodasLidas(executor, usuarioId) {
        return executor('notificacoes_usuarios')
            .where('usuario_id', usuarioId)
            .whereNull('lida_em')
            .update({ lida_em: executor.fn.now() })
            .returning(['notificacao_id', 'usuario_id', 'lida_em']);
    }

    obterPreferencias(executor, usuarioId) {
        return executor('notificacoes_preferencias').where({ usuario_id: usuarioId }).first();
    }

    async salvarPreferencias(executor, usuarioId, preferencias) {
        const atualizadoEm = executor.fn.now();
        const [salvas] = await executor('notificacoes_preferencias')
            .insert({ usuario_id: usuarioId, ...preferencias, atualizado_em: atualizadoEm })
            .onConflict('usuario_id')
            .merge({ ...preferencias, atualizado_em: atualizadoEm })
            .returning('*');
        return salvas;
    }
}

export default new NotificacoesRepository();
