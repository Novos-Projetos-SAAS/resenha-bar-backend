import { baixarEstoqueComanda } from '../estoque/consumo-comanda.service.js';

export class PedidosRepository {
    buscarPedidoPorId(executor, pedidoId) {
        return executor('pedidos as pe')
            .join('comandas as c', 'pe.comanda_id', 'c.id')
            .leftJoin('comanda_participantes as cp', 'pe.participante_id', 'cp.id')
            .leftJoin('usuarios as u', 'pe.usuario_id', 'u.id')
            .select(
                'pe.id',
                'pe.comanda_id',
                'pe.criado_em',
                executor.raw("COALESCE(cp.nome, u.nome, c.cliente_nome, 'Atendimento') AS solicitante_nome")
            )
            .where('pe.id', pedidoId)
            .first();
    }

    listarItensPorPedido(executor, pedidoId) {
        return executor('itens_comanda as ic')
            .leftJoin('produtos as p', 'ic.produto_id', 'p.id')
            .select(
                'ic.id',
                'ic.quantidade',
                'ic.preco_unitario',
                'ic.observacao',
                'ic.status_pedido',
                'ic.produto_nome_snapshot',
                'p.nome as produto_nome_atual'
            )
            .where('ic.pedido_id', pedidoId)
            .whereNull('ic.deletado_em')
            .orderBy('ic.id', 'asc');
    }

    async buscarReplay(executor, escopo, chave) {
        const [campo, id] = Object.entries(escopo)[0];
        // O bloqueio vive até o fim da transação e também cobre comandas distintas.
        await executor.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [`${campo}:${id}:${chave}`]);
        const pedido = await executor('pedidos').where({ ...escopo, idempotency_key: chave }).first();
        if (!pedido) return null;
        const comanda = await executor('comandas').where({ id: pedido.comanda_id }).first();
        const itens = await executor('itens_comanda').where({ pedido_id: pedido.id })
            .whereNull('deletado_em').orderBy('id', 'asc');
        const total_pedido = await this.calcularTotalPedido(executor, pedido.id);
        return { ...pedido, comanda, itens, total_pedido };
    }

    bloquearComanda(executor, comandaId) {
        return executor('comandas').where({ id: comandaId }).whereNull('deletado_em').forUpdate().first();
    }

    listarProdutosDisponiveis(executor, produtoIds) {
        return executor('produtos as p')
            .join('categorias_produtos as c', 'p.categoria_produtos_id', 'c.id')
            .select('p.id', 'p.nome', 'p.preco')
            .whereIn('p.id', produtoIds)
            .where('p.ativo', true).where('c.ativo', true).where('p.preco', '>', 0)
            .whereNull('p.deletado_em').whereNull('c.deletado_em')
            .orderBy('p.id', 'asc').forUpdate('p');
    }

    async inserirPedido(executor, dados) {
        const [pedido] = await executor('pedidos').insert(dados).returning('*');
        return pedido;
    }

    inserirItens(executor, itens) {
        return executor('itens_comanda').insert(itens).returning('*');
    }

    async calcularTotalPedido(executor, pedidoId) {
        const registro = await executor('itens_comanda').where({ pedido_id: pedidoId })
            .whereNull('deletado_em')
            .select(executor.raw('COALESCE(SUM(preco_unitario * quantidade), 0) AS total')).first();
        return Number(registro?.total || 0);
    }

    async recalcularTotalComanda(executor, comandaId) {
        const registro = await executor('itens_comanda').where({ comanda_id: comandaId })
            .whereNull('deletado_em')
            .select(executor.raw('COALESCE(SUM(preco_unitario * quantidade), 0) AS total')).first();
        const total = Number(registro?.total || 0);
        await executor('comandas').where({ id: comandaId })
            .update({ valor_total: total, ultima_interacao_em: executor.fn.now() });
        return total;
    }

    baixarEstoque(executor, linhas, dados) {
        return baixarEstoqueComanda(executor, linhas, dados);
    }

    registrarLog(executor, dados) {
        return executor('logs').insert(dados);
    }
}

export default new PedidosRepository();
