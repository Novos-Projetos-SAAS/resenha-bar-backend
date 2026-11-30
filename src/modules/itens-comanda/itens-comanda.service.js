import connection from "../../database/connection.js";
import lancarErro from "../../utils/error.utils.js";
import { getIO } from "../../socket.js";
import { salaPublicaMesa } from "../../realtime/rooms.js";
import notificacoesService, { executarNotificacaoPosCommit } from "../notificacoes/notificacoes.service.js";

import { baixarEstoqueComanda, devolverEstoqueComanda, validarReposicao } from "../estoque/consumo-comanda.service.js";

const emitirComandaAtualizada = (id, motivo) => {
    try {
        getIO()
            .to("comandas")
            .emit("comanda_atualizada", {
                id: Number(id),
                motivo
            });
    } catch {}
};

const emitirPublicoAtualizado = (mesaId, motivo, payload = {}) => {
    const sala = salaPublicaMesa(mesaId);
    if (!sala) return;

    try {
        getIO().to(sala).emit("publico_atualizado", {
            motivo,
            ...payload
        });
    } catch {}
};

class ItensComandaService {
    async recalcularTotal(comandaId, trx) {
        const resultado = await trx("itens_comanda")
            .where("comanda_id", comandaId)
            .whereNull("deletado_em")
            .select(
                trx.raw(
                    "COALESCE(SUM(preco_unitario * quantidade), 0) AS total"
                )
            )
            .first();

        const valorTotal = Number(resultado?.total || 0);

        await trx("comandas")
            .where("id", comandaId)
            .update({
                valor_total: valorTotal
            });

        return valorTotal;
    }

    async adicionarItem({
        comanda_id,
        produto_id,
        quantidade = 1,
        observacao,
        origem = "Garçom"
    }, contextoReq) {
        const quantidadeNumerica = Number(quantidade);

        if (!Number.isInteger(quantidadeNumerica) || quantidadeNumerica <= 0) {
            lancarErro(
                "A quantidade deve ser um número inteiro maior que zero.",
                400
            );
        }

        if (!["Garçom", "Cliente"].includes(origem)) {
            lancarErro(
                "Origem do pedido inválida.",
                400
            );
        }

        const trx = await connection.transaction();

        try {
            const comanda = await trx("comandas")
                .where("id", comanda_id)
                .whereNull("deletado_em")
                .forUpdate()
                .first();

            if (!comanda) {
                lancarErro(
                    "Comanda não encontrada.",
                    404
                );
            }

            if (comanda.status !== "Aberta") {
                lancarErro(
                    `Não é possível adicionar itens. A comanda está ${comanda.status}.`,
                    400
                );
            }

            const produto = await trx("produtos")
                .where({
                    id: produto_id,
                    ativo: true
                })
                .whereNull("deletado_em")
                .forUpdate()
                .first();

            if (!produto) {
                lancarErro(
                    "Produto não encontrado ou inativo.",
                    404
                );
            }

            if (
                !Number.isFinite(Number(produto.preco)) ||
                Number(produto.preco) <= 0
            ) {
                lancarErro(
                    "Este produto não está disponível para venda porque não possui preço maior que zero.",
                    400
                );
            }

            const [novoItem] = await trx("itens_comanda")
                .insert({
                    comanda_id,
                    produto_id,
                    produto_nome_snapshot: produto.nome,
                    quantidade: quantidadeNumerica,
                    preco_unitario: produto.preco,
                    observacao: observacao?.trim() || null,
                    origem,
                    status_pedido: "Pendente"
                })
                .returning("*");

            await baixarEstoqueComanda(trx, [novoItem], {
                tipo: 'PEDIDO_COMANDA', usuario_id: Number(contextoReq?.usuarioId),
                origem_tipo: 'ITEM_COMANDA', referencia: novoItem.id
            });

            await this.recalcularTotal(
                comanda_id,
                trx
            );

            await trx("logs").insert({
                tipo: "ACAO",
                usuario_id: contextoReq?.usuarioId || null,
                metodo: contextoReq?.reqMethod || "API",
                endpoint: contextoReq?.reqUrl || "/api/itens-comanda",
                acao: "ITENS_COMANDA.ADICIONAR",
                descricao: `Item ${novoItem.id} adicionado na Comanda ${comanda_id} (${quantidadeNumerica}x ${produto.nome}).`,
                payload: JSON.stringify({
                    dados: {
                        comanda_id,
                        produto_id,
                        quantidade: quantidadeNumerica,
                        preco_unitario: produto.preco,
                        origem
                    },
                    contexto: {
                        ip: contextoReq?.ip
                    }
                })
            });

            await trx.commit();

            try {
                getIO()
                    .to("cozinha")
                    .emit("novo_pedido_cozinha", {
                        item_id: novoItem.id,
                        produto_nome: produto.nome,
                        quantidade: novoItem.quantidade,
                        observacao: novoItem.observacao,
                        comanda_id: novoItem.comanda_id
                    });
            } catch {}

            emitirComandaAtualizada(
                comanda_id,
                "item_adicionado"
            );

            emitirPublicoAtualizado(
                comanda.mesa_id,
                "item_adicionado_pelo_estabelecimento",
                { comanda_id: Number(comanda_id) }
            );

            return novoItem;
        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }

    async listarPorComanda(comanda_id) {
        return connection("itens_comanda as ic")
            .leftJoin(
                "produtos as p",
                "ic.produto_id",
                "p.id"
            )
            .select(
                "ic.id",
                "ic.quantidade",
                "ic.preco_unitario",
                "ic.observacao",
                "ic.status_pedido",
                "ic.origem",
                "ic.criado_em",
                connection.raw(
                    "COALESCE(ic.produto_nome_snapshot, p.nome, 'Produto') as produto_nome"
                )
            )
            .where(
                "ic.comanda_id",
                comanda_id
            )
            .whereNull("ic.deletado_em")
            .orderBy(
                "ic.criado_em",
                "desc"
            );
    }

    async atualizarStatus(id, { status_pedido }, contextoReq) {
        const STATUS_VALIDOS = [
            "Pendente",
            "Preparando",
            "Pronto",
            "Entregue"
        ];

        const TRANSICOES = {
            Pendente: ["Preparando"],
            Preparando: ["Pronto"],
            Pronto: ["Entregue"],
            Entregue: []
        };

        if (!STATUS_VALIDOS.includes(status_pedido)) {
            lancarErro(
                "Status de pedido inválido.",
                400
            );
        }

        const trx = await connection.transaction();

        try {
            const referencia = await trx("itens_comanda").where("id",id).first();
            if (!referencia) lancarErro("Item não encontrado.",404);
            const comanda = await trx("comandas").where("id",referencia.comanda_id)
                .whereNull("deletado_em").forUpdate().first();
            if (!comanda || comanda.status === "Cancelada") lancarErro("Comanda indisponível.",409);
            const item = await trx("itens_comanda")
                .where("id", id)
                .whereNull("deletado_em")
                .forUpdate()
                .first();

            if (!item) {
                lancarErro(
                    "Item não encontrado.",
                    404
                );
            }

            if (item.status_pedido === status_pedido) {
                await trx.commit();
                return item;
            }

            if (
                !TRANSICOES[item.status_pedido]
                    ?.includes(status_pedido)
            ) {
                lancarErro(
                    `Não é possível alterar o pedido de ${item.status_pedido} para ${status_pedido}.`,
                    400
                );
            }

            const [itemAtualizado] = await trx("itens_comanda")
                .where("id", id)
                .update({ status_pedido })
                .returning("*");

            await trx("logs").insert({
                tipo: "ACAO",
                usuario_id: contextoReq?.usuarioId || null,
                metodo: contextoReq?.reqMethod || "API",
                endpoint: contextoReq?.reqUrl,
                acao: "ITENS_COMANDA.ATUALIZAR_STATUS",
                descricao: `Status do item ${id} alterado de ${item.status_pedido} para ${status_pedido}.`,
                payload: JSON.stringify({
                    dados: {
                        status_anterior: item.status_pedido,
                        status_novo: status_pedido
                    },
                    contexto: {
                        ip: contextoReq?.ip
                    }
                })
            });

            await trx.commit();

            if (itemAtualizado.pedido_id) {
                await executarNotificacaoPosCommit(
                    () => notificacoesService.avaliarPedidoAposMudanca(itemAtualizado.pedido_id)
                );
            }

            try {
                getIO().to("cozinha").emit("pedido_cozinha_atualizado", {
                    item_id: Number(id),
                    status_pedido
                });
            } catch {}

            emitirComandaAtualizada(
                item.comanda_id,
                "status_pedido_atualizado"
            );

            emitirPublicoAtualizado(
                comanda?.mesa_id,
                "status_pedido_atualizado",
                {
                    comanda_id: Number(item.comanda_id),
                    item_id: Number(id),
                    status_pedido
                }
            );

            return itemAtualizado;
        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }

    async removerItem(id, contextoReq, reposicao = {}) {
        const { repor_estoque, motivo } = validarReposicao(reposicao);
        const trx = await connection.transaction();

        try {
            // Ordem comum com cancelamento da comanda: pai antes dos itens.
            const referencia = await trx("itens_comanda").where("id", id).first();
            if (!referencia) lancarErro("Item não encontrado.",404);
            const comanda = await trx("comandas").where("id",referencia.comanda_id)
                .whereNull("deletado_em").forUpdate().first();
            if (!comanda) lancarErro("Comanda não encontrada.",404);
            const item = await trx("itens_comanda").where("id",id).forUpdate().first();
            if (!item || item.deletado_em) lancarErro("Este item já foi removido.",400);
            if (comanda.status !== "Aberta") lancarErro(`Não é possível remover itens de uma comanda ${comanda.status}.`,400);
            if (repor_estoque) await devolverEstoqueComanda(trx,[item],contextoReq?.usuarioId,motivo);

            await trx("itens_comanda")
                .where("id", id)
                .update({
                    deletado_em: trx.fn.now()
                });

            const valorTotal = await this.recalcularTotal(
                item.comanda_id,
                trx
            );

            await trx("logs").insert({
                tipo: "ACAO",
                usuario_id: contextoReq?.usuarioId || null,
                metodo: contextoReq?.reqMethod || "API",
                endpoint: contextoReq?.reqUrl,
                acao: "ITENS_COMANDA.REMOVER",
                descricao: `Item ${id} removido da Comanda ${item.comanda_id}.`,
                payload: JSON.stringify({
                    dados: {
                        item_id: id,
                        comanda_id: item.comanda_id,
                        valor_total_recalculado: valorTotal,
                        repor_estoque, motivo
                    },
                    contexto: {
                        ip: contextoReq?.ip
                    }
                })
            });

            await trx.commit();

            if (item.pedido_id) {
                await executarNotificacaoPosCommit(
                    () => notificacoesService.avaliarPedidoAposMudanca(item.pedido_id)
                );
            }

            emitirComandaAtualizada(
                item.comanda_id,
                "item_removido"
            );

            emitirPublicoAtualizado(
                comanda.mesa_id,
                "item_removido_pelo_estabelecimento",
                { comanda_id: Number(item.comanda_id) }
            );
        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }

    async listarFilaCozinha() {
        return connection("itens_comanda as ic")
            .leftJoin(
                "produtos as p",
                "ic.produto_id",
                "p.id"
            )
            .join(
                "comandas as c",
                "ic.comanda_id",
                "c.id"
            )
            .join(
                "mesas as m",
                "c.mesa_id",
                "m.id"
            )
            .leftJoin(
                "pedidos as pe",
                "ic.pedido_id",
                "pe.id"
            )
            .leftJoin(
                "comanda_participantes as cp",
                "pe.participante_id",
                "cp.id"
            )
            .leftJoin(
                "usuarios as u",
                "pe.usuario_id",
                "u.id"
            )
            .select(
                "ic.id as item_id",
                "ic.pedido_id",
                "ic.quantidade",
                "ic.observacao",
                "ic.origem",
                "ic.status_pedido",
                "ic.criado_em",
                connection.raw(
                    "COALESCE(ic.produto_nome_snapshot, p.nome, 'Produto') as produto_nome"
                ),
                "m.numero as numero_mesa",
                "c.id as comanda_id",
                "c.cliente_nome",
                connection.raw(
                    "COALESCE(cp.nome, u.nome, c.cliente_nome, 'Atendimento') as solicitante_nome"
                )
            )
            .whereIn(
                "ic.status_pedido",
                ["Pendente", "Preparando", "Pronto"]
            )
            .whereNull("ic.deletado_em")
            .whereNull("c.deletado_em")
            .whereIn(
                "c.status",
                ["Aberta", "Aguardando Pagamento"]
            )
            .orderBy(
                "ic.criado_em",
                "asc"
            );
    }
}

export default new ItensComandaService();
