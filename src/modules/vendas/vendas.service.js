import connection from "../../database/connection.js";
import lancarErro from "../../utils/error.utils.js";
import { MAX_CENTAVOS, deCentavos, paraCentavos, somarCentavos } from "./vendas-pagamentos.utils.js";

import { validarChaveVenda, hashVenda, buscarReplayVenda } from './vendas-idempotencia.js';
import { baixarEstoqueVenda, devolverEstoqueVenda } from '../estoque/consumo-venda.service.js';
import { validarReposicao } from '../estoque/consumo-comanda.service.js';

const normalizarTexto = valor => typeof valor === "string" ? valor.trim() : "";

const validarId = id => {
    const numero = Number(id);
    if (!Number.isInteger(numero) || numero <= 0) lancarErro("Identificador de venda inválido.", 400);
    return numero;
};

const validarData = (valor, campo) => {
    if (valor && !/^\d{4}-\d{2}-\d{2}$/.test(valor)) lancarErro(`${campo} inválida. Use o formato AAAA-MM-DD.`, 400);
};

class VendasService {
    validarItens(itens) {
        if (!Array.isArray(itens) || itens.length === 0) lancarErro("Adicione pelo menos um produto à venda.", 400);
        if (itens.length > 100) lancarErro("A venda excede o limite de 100 linhas de produtos.", 400);

        const consolidados = new Map();

        for (const item of itens) {
            const produtoId = Number(item?.produto_id);
            const quantidade = Number(item?.quantidade);
            const observacao = normalizarTexto(item?.observacao) || null;

            if (observacao && observacao.length > 255) lancarErro("A observação de um item não pode ultrapassar 255 caracteres.", 400);
            if (!Number.isInteger(produtoId) || produtoId <= 0) lancarErro("Um ou mais produtos possuem identificador inválido.", 400);
            if (!Number.isInteger(quantidade) || quantidade <= 0 || quantidade > 999) lancarErro("A quantidade de cada produto deve ser um inteiro entre 1 e 999.", 400);

            const chave = `${produtoId}|${observacao || ""}`;
            const atual = consolidados.get(chave);
            const novaQuantidade = (atual?.quantidade || 0) + quantidade;

            if (novaQuantidade > 999) lancarErro("A quantidade total de um produto não pode ultrapassar 999 unidades.", 400);
            consolidados.set(chave, { produto_id: produtoId, quantidade: novaQuantidade, observacao });
        }

        return [...consolidados.values()];
    }

    async calcularPagamentos({ pagamentos, forma_pagamento, valor_recebido, totalCentavos, trx }) {
        const pagamentosNovos = Array.isArray(pagamentos) && pagamentos.length > 0;

        if (!pagamentosNovos) {
            const nome = normalizarTexto(forma_pagamento);
            if (!nome) lancarErro("Selecione uma forma de pagamento.", 400);

            const metodo = await trx("metodos_pagamento")
                .whereRaw("LOWER(nome) = LOWER(?)", [nome])
                .where({ ativo: true })
                .whereNull("deletado_em")
                .first();

            if (!metodo) lancarErro("Método de pagamento inválido ou inativo.", 400);

            return this.montarPagamentosCalculados([
                { metodo, valor_centavos: totalCentavos, valor_recebido }
            ], totalCentavos);
        }

        if (pagamentos.length > 50) lancarErro("A venda não pode possuir mais de 50 pagamentos.", 400);

        const normalizados = pagamentos.map((pagamento, index) => {
            const metodoId = Number(pagamento?.metodo_pagamento_id);
            const valorCentavos = paraCentavos(pagamento?.valor);

            if (!Number.isInteger(metodoId) || metodoId <= 0) lancarErro(`Método de pagamento inválido na linha ${index + 1}.`, 400);
            if (!Number.isFinite(valorCentavos) || valorCentavos <= 0 || valorCentavos > MAX_CENTAVOS) lancarErro(`Valor inválido no pagamento ${index + 1}.`, 400);

            return { metodo_pagamento_id: metodoId, valor_centavos: valorCentavos, valor_recebido: pagamento?.valor_recebido };
        });

        if (somarCentavos(normalizados) !== totalCentavos) lancarErro("A soma dos pagamentos deve ser exatamente igual ao total da venda.", 400);

        const ids = [...new Set(normalizados.map(pagamento => pagamento.metodo_pagamento_id))];
        const metodos = await trx("metodos_pagamento")
            .whereIn("id", ids)
            .where({ ativo: true })
            .whereNull("deletado_em")
            .select("id", "nome");

        if (metodos.length !== ids.length) lancarErro("Um ou mais métodos de pagamento estão inválidos ou inativos.", 400);

        const metodosPorId = new Map(metodos.map(metodo => [Number(metodo.id), metodo]));
        const comMetodos = normalizados.map(pagamento => ({ ...pagamento, metodo: metodosPorId.get(pagamento.metodo_pagamento_id) }));

        return this.montarPagamentosCalculados(comMetodos, totalCentavos);
    }

    montarPagamentosCalculados(pagamentos, totalCentavos) {
        let trocoTotalCentavos = 0;
        let valorRecebidoTotalCentavos = 0;

        const calculados = pagamentos.map((pagamento, index) => {
            const metodo = pagamento.metodo;
            const dinheiro = metodo.nome.trim().toLowerCase() === "dinheiro";
            let recebidoCentavos = null;
            let trocoCentavos = 0;

            if (dinheiro) {
                recebidoCentavos = paraCentavos(pagamento.valor_recebido);
                if (!Number.isFinite(recebidoCentavos) || recebidoCentavos < pagamento.valor_centavos || recebidoCentavos > MAX_CENTAVOS) {
                    lancarErro(`O valor recebido em dinheiro no pagamento ${index + 1} deve ser igual ou maior que o valor desse pagamento.`, 400);
                }
                trocoCentavos = recebidoCentavos - pagamento.valor_centavos;
                trocoTotalCentavos += trocoCentavos;
                valorRecebidoTotalCentavos += recebidoCentavos;
            } else {
                valorRecebidoTotalCentavos += pagamento.valor_centavos;
            }

            return {
                metodo_pagamento_id: metodo.id,
                metodo_pagamento_nome: metodo.nome,
                valor_centavos: pagamento.valor_centavos,
                valor: deCentavos(pagamento.valor_centavos),
                valor_recebido: dinheiro ? deCentavos(recebidoCentavos) : null,
                troco: deCentavos(trocoCentavos)
            };
        });

        if (somarCentavos(calculados) !== totalCentavos) lancarErro("A soma dos pagamentos deve ser exatamente igual ao total da venda.", 400);

        if (trocoTotalCentavos > MAX_CENTAVOS) lancarErro("O troco total da venda excede o limite suportado.", 400);

        return {
            pagamentos: calculados,
            metodoResumo: calculados.length === 1 ? calculados[0].metodo_pagamento_nome : "Múltiplos",
            valorRecebidoTotal: calculados.length === 1 ? deCentavos(valorRecebidoTotalCentavos) : deCentavos(totalCentavos),
            trocoTotal: deCentavos(trocoTotalCentavos)
        };
    }

    async finalizarVendaRapida({ pagamentos, forma_pagamento, valor_recebido, observacao, itens, idempotency_key }, contextoReq) {
        const usuarioId = validarId(contextoReq?.usuarioId);
        const chave = validarChaveVenda(idempotency_key);
        const itensValidados = this.validarItens(itens);
        const observacaoVenda = normalizarTexto(observacao) || null;

        if (observacaoVenda && observacaoVenda.length > 255) lancarErro("A observação da venda não pode ultrapassar 255 caracteres.", 400);

        const hash = hashVenda({itens:itensValidados,observacao:observacaoVenda,pagamentos,forma_pagamento,valor_recebido});
        const trx = await connection.transaction();

        try {
            const replay = await buscarReplayVenda(trx,usuarioId,chave,hash);
            if(replay){await trx.commit();return replay;}
            const caixa = await trx("caixas").where("status", "Aberto").forUpdate().first();
            if (!caixa) lancarErro("Não é possível realizar uma venda rápida porque não existe caixa aberto.", 403);

            const produtoIds = [...new Set(itensValidados.map(item => item.produto_id))];
            const produtos = await trx("produtos as p")
                .join("categorias_produtos as c","p.categoria_produtos_id","c.id")
                .whereIn("p.id", produtoIds).where("p.ativo",true).where("c.ativo",true)
                .whereNull("p.deletado_em").whereNull("c.deletado_em")
                .select("p.id", "p.nome", "p.preco").orderBy("p.id").forUpdate("p");

            if (produtos.length !== produtoIds.length) lancarErro("Um ou mais produtos não estão disponíveis para venda.", 400);

            const produtosPorId = new Map(produtos.map(produto => [Number(produto.id), produto]));
            let totalCentavos = 0;

            const itensCalculados = itensValidados.map(item => {
                const produto = produtosPorId.get(item.produto_id);
                const precoCentavos = paraCentavos(produto.preco);

                if (!Number.isFinite(precoCentavos) || precoCentavos <= 0) lancarErro(`O produto ${produto.nome} possui preço inválido.`, 409);

                const subtotalCentavos = precoCentavos * item.quantidade;
                totalCentavos += subtotalCentavos;

                return {
                    produto_id: produto.id,
                    produto_nome: produto.nome,
                    quantidade: item.quantidade,
                    preco_unitario: deCentavos(precoCentavos),
                    subtotal: deCentavos(subtotalCentavos),
                    observacao: item.observacao
                };
            });

            if (totalCentavos <= 0) lancarErro("O valor total da venda deve ser maior que zero.", 400);
            if (totalCentavos > MAX_CENTAVOS) lancarErro("O valor total da venda excede o limite suportado.", 400);

            const pagamentoCalculado = await this.calcularPagamentos({ pagamentos, forma_pagamento, valor_recebido, totalCentavos, trx });
            const valorTotal = deCentavos(totalCentavos);

            const [venda] = await trx("vendas").insert({
                caixa_id: caixa.id,
                usuario_id: contextoReq?.usuarioId || null,
                status: "Finalizada",
                valor_total: valorTotal,
                metodo_pagamento: pagamentoCalculado.metodoResumo,
                valor_recebido: pagamentoCalculado.valorRecebidoTotal,
                troco: pagamentoCalculado.trocoTotal,
                observacao: observacaoVenda,
                finalizado_em: trx.fn.now()
            }).returning("*");

            const linhas = await trx("vendas_itens").insert(itensCalculados.map(item => ({ ...item, venda_id: venda.id }))).returning("*");
            await baixarEstoqueVenda(trx,venda,linhas,usuarioId);
            await trx("vendas_idempotencia").insert({usuario_id:usuarioId,chave,request_hash:hash,venda_id:venda.id});

            await trx("vendas_pagamentos").insert(pagamentoCalculado.pagamentos.map(pagamento => ({
                venda_id: venda.id,
                metodo_pagamento_id: pagamento.metodo_pagamento_id,
                metodo_pagamento_nome: pagamento.metodo_pagamento_nome,
                valor: pagamento.valor,
                valor_recebido: pagamento.valor_recebido,
                troco: pagamento.troco
            })));

            await trx("caixas_movimentacoes").insert(pagamentoCalculado.pagamentos.map(pagamento => ({
                caixa_id: caixa.id,
                tipo: "ENTRADA",
                categoria: "VENDA",
                valor: pagamento.valor,
                forma_pagamento: pagamento.metodo_pagamento_nome,
                comanda_id: null,
                venda_id: venda.id,
                observacao: `Venda rápida #${venda.id}`,
                usuario_id: contextoReq?.usuarioId || null
            })));

            const resumoPagamentos = pagamentoCalculado.pagamentos.map(pagamento => `${pagamento.metodo_pagamento_nome}: R$ ${pagamento.valor.toFixed(2)}`).join(" | ");

            await trx("logs").insert({
                tipo: "ACAO",
                usuario_id: contextoReq?.usuarioId || null,
                metodo: contextoReq?.reqMethod || "API",
                endpoint: contextoReq?.reqUrl || "/api/caixa/venda-rapida",
                acao: "VENDAS.CRIAR",
                descricao: `Venda rápida ${venda.id} finalizada. Valor: R$ ${valorTotal.toFixed(2)}. Pagamentos: ${resumoPagamentos}.`,
                payload: JSON.stringify({
                    dados: {
                        venda_id: venda.id,
                        caixa_id: caixa.id,
                        valor_total: valorTotal,
                        pagamentos: pagamentoCalculado.pagamentos,
                        quantidade_itens: itensCalculados.reduce((total, item) => total + item.quantidade, 0)
                    },
                    contexto: { ip: contextoReq?.ip }
                })
            });

            await trx.commit();
            return { venda, itens: itensCalculados, pagamentos: pagamentoCalculado.pagamentos, repetida:false };
        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }

    async listarTodos({ termo = "", status, metodo_pagamento, usuario_id, data_inicio, data_fim, pagina = 1, limite = 20 }) {
        validarData(data_inicio, "Data inicial");
        validarData(data_fim, "Data final");
        if (data_inicio && data_fim && data_inicio > data_fim) lancarErro("A data inicial não pode ser posterior à data final.", 400);

        const paginaAtual = Math.max(Number(pagina) || 1, 1);
        const limiteAtual = Math.min(Math.max(Number(limite) || 20, 1), 100);
        const offset = (paginaAtual - 1) * limiteAtual;

        const filtrarMetodo = (builder, metodo) => {
            builder.where(function () {
                this.whereRaw("LOWER(v.metodo_pagamento) = LOWER(?)", [metodo]).orWhereExists(function () {
                    this.select(connection.raw("1"))
                        .from("vendas_pagamentos as vp")
                        .whereRaw("vp.venda_id = v.id")
                        .whereRaw("LOWER(vp.metodo_pagamento_nome) = LOWER(?)", [metodo]);
                });
            });
        };

        const base = builder => {
            builder.whereNull("v.deletado_em");
            if (status) builder.where("v.status", status);
            if (metodo_pagamento) filtrarMetodo(builder, metodo_pagamento);
            if (usuario_id) builder.where("v.usuario_id", usuario_id);
            if (data_inicio) builder.whereRaw("v.criado_em::date >= ?", [data_inicio]);
            if (data_fim) builder.whereRaw("v.criado_em::date <= ?", [data_fim]);

            const termoLimpo = normalizarTexto(termo);

            if (termoLimpo) {
                const idBusca = Number(termoLimpo.replace("#", ""));

                builder.where(function () {
                    if (Number.isInteger(idBusca) && idBusca > 0) this.orWhere("v.id", idBusca);
                    this.orWhere("u.nome", "ilike", `%${termoLimpo}%`)
                        .orWhere("v.metodo_pagamento", "ilike", `%${termoLimpo}%`)
                        .orWhereExists(function () {
                            this.select(connection.raw("1"))
                                .from("vendas_pagamentos as vp")
                                .whereRaw("vp.venda_id = v.id")
                                .where("vp.metodo_pagamento_nome", "ilike", `%${termoLimpo}%`);
                        });
                });
            }
        };

        const query = connection("vendas as v").leftJoin("usuarios as u", "v.usuario_id", "u.id").select("v.*", "u.nome as usuario_nome");
        const count = connection("vendas as v").leftJoin("usuarios as u", "v.usuario_id", "u.id").countDistinct("v.id as total");
        base(query);
        base(count);

        const [vendas, [{ total }]] = await Promise.all([
            query.orderBy("v.criado_em", "desc").limit(limiteAtual).offset(offset),
            count
        ]);

        const totalRegistros = Number(total || 0);

        return {
            vendas,
            paginacao: {
                total_registros: totalRegistros,
                pagina_atual: paginaAtual,
                limite_por_pagina: limiteAtual,
                total_paginas: Math.max(Math.ceil(totalRegistros / limiteAtual), 1)
            }
        };
    }

    async listarPorId(id) {
        const vendaId = validarId(id);
        const venda = await connection("vendas as v")
            .leftJoin("usuarios as u", "v.usuario_id", "u.id")
            .select("v.*", "u.nome as usuario_nome")
            .where("v.id", vendaId)
            .whereNull("v.deletado_em")
            .first();

        if (!venda) lancarErro("Venda não encontrada.", 404);

        const [itens, pagamentos] = await Promise.all([
            connection("vendas_itens").where("venda_id", venda.id).orderBy("id", "asc"),
            connection("vendas_pagamentos").where("venda_id", venda.id).orderBy("id", "asc")
        ]);

        return { venda, itens, pagamentos };
    }

    async cancelar(id, { motivo, repor_estoque, motivo_reposicao }, contextoReq) {
        const vendaId = validarId(id);
        const motivoCancelamento = normalizarTexto(motivo);
        const reposicao = validarReposicao({repor_estoque,motivo:motivo_reposicao});

        if (motivoCancelamento.length < 3) lancarErro("Informe o motivo do cancelamento.", 400);
        if (motivoCancelamento.length > 255) lancarErro("O motivo do cancelamento não pode ultrapassar 255 caracteres.", 400);

        const trx = await connection.transaction();

        try {
            const venda = await trx("vendas").where("id", vendaId).whereNull("deletado_em").forUpdate().first();
            if (!venda) lancarErro("Venda não encontrada.", 404);
            if (venda.status === "Cancelada") lancarErro("Esta venda já foi cancelada.", 400);
            if (venda.status !== "Finalizada") lancarErro(`Não é possível cancelar uma venda com status ${venda.status}.`, 400);

            const caixa = await trx("caixas").where("id", venda.caixa_id).forUpdate().first();
            if (!caixa || caixa.status !== "Aberto") lancarErro("Esta venda não pode mais ser cancelada porque o caixa original já foi fechado.", 400);

            const movimentosOriginais = await trx("caixas_movimentacoes").where({ venda_id: venda.id, categoria: "VENDA" });
            if (!movimentosOriginais.length) lancarErro("A movimentação financeira original desta venda não foi encontrada.", 409);

            const estornoExistente = await trx("caixas_movimentacoes").where({ venda_id: venda.id, categoria: "ESTORNO" }).first();
            if (estornoExistente) lancarErro("Esta venda já possui um estorno registrado.", 409);

            let pagamentos = await trx("vendas_pagamentos").where("venda_id", venda.id).orderBy("id", "asc");

            if (!pagamentos.length) {
                pagamentos = [{
                    metodo_pagamento_nome: venda.metodo_pagamento,
                    valor: venda.valor_total,
                    valor_recebido: venda.valor_recebido,
                    troco: venda.troco
                }];
            }

            const devolucao = reposicao.repor_estoque ? await devolverEstoqueVenda(trx,venda,validarId(contextoReq?.usuarioId),reposicao.motivo) : null;
            const [vendaCancelada] = await trx("vendas")
                .where("id", venda.id)
                .update({ status: "Cancelada", motivo_cancelamento: motivoCancelamento, cancelado_em: trx.fn.now() })
                .returning("*");

            await trx("caixas_movimentacoes").insert(pagamentos.map(pagamento => ({
                caixa_id: venda.caixa_id,
                tipo: "SAIDA",
                categoria: "ESTORNO",
                valor: pagamento.valor,
                forma_pagamento: pagamento.metodo_pagamento_nome,
                comanda_id: null,
                venda_id: venda.id,
                observacao: `Estorno da Venda rápida #${venda.id}: ${motivoCancelamento}`,
                usuario_id: contextoReq?.usuarioId || null
            })));

            await trx("logs").insert({
                tipo: "ACAO",
                usuario_id: contextoReq?.usuarioId || null,
                metodo: contextoReq?.reqMethod || "API",
                endpoint: contextoReq?.reqUrl,
                acao: "VENDAS.CANCELAR",
                descricao: `Venda rápida ${venda.id} cancelada e estornada. Valor: R$ ${Number(venda.valor_total).toFixed(2)}.`,
                payload: JSON.stringify({
                    dados: {
                        venda_id: venda.id,
                        caixa_id: venda.caixa_id,
                        valor_total: venda.valor_total,
                        pagamentos: pagamentos.map(pagamento => ({ metodo_pagamento: pagamento.metodo_pagamento_nome, valor: pagamento.valor })),
                        motivo: motivoCancelamento,
                        repor_estoque:reposicao.repor_estoque,motivo_reposicao:reposicao.motivo,estoque_reposto:!!devolucao
                    },
                    contexto: { ip: contextoReq?.ip }
                })
            });

            await trx.commit();
            return {...vendaCancelada,estoque_reposto:!!devolucao};
        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }
}

export default new VendasService();
