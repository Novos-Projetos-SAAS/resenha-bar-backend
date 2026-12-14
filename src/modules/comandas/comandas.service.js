import connection from '../../database/connection.js';
import lancarErro from '../../utils/error.utils.js';
import { getIO } from '../../socket.js';
import { salaPublicaMesa } from '../../realtime/rooms.js';
import notificacoesService, { executarNotificacaoPosCommit } from '../notificacoes/notificacoes.service.js';

import { devolverEstoqueComanda, validarReposicao } from '../estoque/consumo-comanda.service.js';

import { invalidarSockets } from '../../realtime/socket-invalidation.js';

const STATUS_COMANDA_ATIVA = ['Aberta', 'Aguardando Pagamento'];

function emitirComanda(id, motivo) {
    try {
        const io = getIO();
        io.to('comandas').emit('comanda_atualizada', { id: Number(id), motivo });
        io.to('comandas').emit('comandas_lista_atualizada', { motivo, id: Number(id) });
        io.to('mesas').emit('mesas_lista_atualizada');
    } catch {}
}

function emitirPublico(mesaId, evento, payload = {}) {
    const sala = salaPublicaMesa(mesaId);
    if (!sala) return;

    try {
        getIO().to(sala).emit(evento, payload);
    } catch {}
}

async function revogarSessoesPublicas(trx, comandaId) {
    await trx('sessoes_publicas')
        .where({ comanda_id: comandaId })
        .whereNull('revogado_em')
        .update({ revogado_em: trx.fn.now() });

    await trx('comanda_participantes')
        .where({ comanda_id: comandaId, ativo: true })
        .update({ ativo: false });
}

class ComandasService {

    async abrir({ mesa_id, qr_token, cliente_nome }, contextoReq) {
        const trx = await connection.transaction();

        try {
            let queryMesa = trx('mesas').whereNull('deletado_em');

            if (qr_token) queryMesa.where('qr_token', qr_token);
            else queryMesa.where('id', mesa_id);

            const mesa = await queryMesa.forUpdate().first();

            if (!mesa) lancarErro('Mesa inválida ou não encontrada.', 404);

            const comandaExistente = await trx('comandas').where('mesa_id', mesa.id).whereIn('status', STATUS_COMANDA_ATIVA).whereNull('deletado_em').orderBy('criado_em', 'desc').first();

            if (comandaExistente) {
                await trx.commit();

                return {
                    comanda: comandaExistente,
                    mensagem: 'Esta mesa já possui uma comanda ativa.'
                };
            }

            if (mesa.status !== 'Livre') {
                lancarErro(`A Mesa ${mesa.numero} não está disponível. Status atual: ${mesa.status}.`, 400);
            }

            const caixaAtual = await trx('caixas').where('status', 'Aberto').forUpdate().first();

            if (!caixaAtual) lancarErro('Não é possível abrir uma comanda porque não existe caixa aberto.', 403);

            await trx('mesas').where('id', mesa.id).update({ status: 'Ocupada' });

            const [novaComanda] = await trx('comandas').insert({
                mesa_id: mesa.id,
                caixa_id: caixaAtual.id,
                cliente_nome: cliente_nome?.trim() || null,
                status: 'Aberta',
                valor_total: 0
            }).returning('*');

            await trx('logs').insert({
                tipo: 'ACAO',
                usuario_id: contextoReq?.usuarioId || null,
                metodo: contextoReq?.reqMethod || 'API',
                endpoint: contextoReq?.reqUrl || '/api/comandas/abrir',
                acao: 'COMANDAS.ABRIR',
                descricao: `Comanda ${novaComanda.id} aberta para a Mesa ${mesa.numero}.`,
                payload: JSON.stringify({ dados: { mesa_id: mesa.id, cliente_nome }, contexto: { ip: contextoReq?.ip } })
            });

            await trx.commit();
            emitirComanda(novaComanda.id, 'comanda_aberta');
            emitirPublico(mesa.id, 'publico_atualizado', { motivo: 'comanda_aberta', comanda_id: Number(novaComanda.id) });

            return { comanda: novaComanda, mensagem: 'Comanda aberta com sucesso!' };

        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }

    async listarTodos({ status, mesa_id, pagina = 1, limite = 10 }) {
        const offset = (pagina - 1) * limite;

        const queryBuilder = connection('comandas as c').join('mesas as m', 'c.mesa_id', 'm.id').select('c.*', 'm.numero as numero_mesa').whereNull('c.deletado_em');
        const countBuilder = connection('comandas as c').whereNull('c.deletado_em').count('c.id as total');

        if (status) {
            queryBuilder.where('c.status', status);
            countBuilder.where('c.status', status);
        }

        if (mesa_id) {
            queryBuilder.where('c.mesa_id', mesa_id);
            countBuilder.where('c.mesa_id', mesa_id);
        }

        const [comandas, [{ total }]] = await Promise.all([
            queryBuilder.orderBy('c.criado_em', 'desc').offset(offset).limit(limite),
            countBuilder
        ]);

        return {
            comandas,
            paginacao: {
                total_registros: parseInt(total, 10),
                pagina_atual: pagina,
                limite_por_pagina: limite,
                total_paginas: Math.ceil(total / limite)
            }
        };
    }

    async listarPorId(id) {
        const comanda = await connection('comandas as c').join('mesas as m', 'c.mesa_id', 'm.id').select('c.*', 'm.numero as numero_mesa').where('c.id', id).whereNull('c.deletado_em').first();

        if (!comanda) lancarErro('Comanda não encontrada.', 404);

        return comanda;
    }

    async solicitarPagamento(id, contextoReq) {
        const trx = await connection.transaction();

        try {
            const comanda = await trx('comandas').where('id', id).whereNull('deletado_em').forUpdate().first();

            if (!comanda) lancarErro('Comanda não encontrada.', 404);

            if (comanda.status === 'Aguardando Pagamento') {
                await trx.commit();
                return comanda;
            }

            if (comanda.status !== 'Aberta') lancarErro(`Não é possível solicitar pagamento de uma comanda ${comanda.status}.`, 400);

            if (Number(comanda.valor_total) <= 0) lancarErro('Não é possível solicitar pagamento de uma comanda sem valor.', 400);

            const [comandaAtualizada] = await trx('comandas').where('id', id).update({ status: 'Aguardando Pagamento' }).returning('*');

            await trx('mesas').where('id', comanda.mesa_id).update({ status: 'Fechando' });

            await trx('logs').insert({
                tipo: 'ACAO',
                usuario_id: contextoReq?.usuarioId || null,
                metodo: contextoReq?.reqMethod || 'API',
                endpoint: contextoReq?.reqUrl,
                acao: 'COMANDAS.SOLICITAR_PAGAMENTO',
                descricao: `Pagamento solicitado para a Comanda ${id}.`,
                payload: JSON.stringify({ dados: { valor_total: comanda.valor_total }, contexto: { ip: contextoReq?.ip } })
            });

            await trx.commit();

            await executarNotificacaoPosCommit(
                () => notificacoesService.notificarContaSolicitada({
                    id: comandaAtualizada.id,
                    mesa_id: comanda.mesa_id
                })
            );

            emitirComanda(id, 'pagamento_solicitado');
            emitirPublico(comanda.mesa_id, 'publico_atualizado', {
                motivo: 'pagamento_solicitado',
                comanda_id: Number(id)
            });

            return comandaAtualizada;

        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }

    async fechar(id, { metodo_pagamento }, contextoReq) {
        const metodoInformado = typeof metodo_pagamento === 'string' ? metodo_pagamento.trim() : '';

        if (!metodoInformado) lancarErro('Informe um método de pagamento.', 400);

        const trx = await connection.transaction();

        try {
            const comanda = await trx('comandas').where('id', id).whereNull('deletado_em').forUpdate().first();

            if (!comanda) lancarErro('Comanda não encontrada.', 404);
            if (comanda.status === 'Paga') lancarErro('Esta comanda já foi paga.', 400);
            if (comanda.status === 'Cancelada') lancarErro('Não é possível receber uma comanda cancelada.', 400);
            if (!STATUS_COMANDA_ATIVA.includes(comanda.status)) lancarErro(`Status inválido para pagamento: ${comanda.status}.`, 400);
            if (Number(comanda.valor_total) <= 0) lancarErro('Não é possível receber uma comanda sem valor.', 400);

            let caixa = await trx('caixas').where('id', comanda.caixa_id).forUpdate().first();

            if (!caixa) lancarErro('O caixa original desta comanda não foi encontrado.', 400);

            if (caixa.status !== 'Aberto') {
                const caixaOriginalId = caixa.id;
                const caixaAtual = await trx('caixas').where('status', 'Aberto').forUpdate().first();

                if (!caixaAtual) lancarErro('O caixa original desta comanda está fechado e não existe nenhum caixa aberto para receber o pagamento.', 400);

                await trx('comandas').where('id', comanda.id).update({ caixa_id: caixaAtual.id });

                await trx('logs').insert({
                    tipo: 'ACAO',
                    usuario_id: contextoReq?.usuarioId || null,
                    metodo: contextoReq?.reqMethod || 'API',
                    endpoint: contextoReq?.reqUrl,
                    acao: 'COMANDAS.TRANSFERIR_CAIXA',
                    descricao: `Comanda ${comanda.id} transferida do Caixa ${caixaOriginalId} para o Caixa ${caixaAtual.id} antes do recebimento.`,
                    payload: JSON.stringify({ dados: { comanda_id: comanda.id, caixa_anterior_id: caixaOriginalId, caixa_atual_id: caixaAtual.id }, contexto: { ip: contextoReq?.ip } })
                });

                comanda.caixa_id = caixaAtual.id;
                caixa = caixaAtual;
            }

            const metodoPagamento = await trx('metodos_pagamento').whereRaw('LOWER(nome) = LOWER(?)', [metodoInformado]).where('ativo', true).whereNull('deletado_em').first();

            if (!metodoPagamento) lancarErro('Método de pagamento inválido ou inativo.', 400);

            const movimentacaoExistente = await trx('caixas_movimentacoes').where({ comanda_id: comanda.id, categoria: 'VENDA' }).first();

            if (movimentacaoExistente) lancarErro('Esta comanda já possui uma venda registrada no caixa.', 400);

            const [comandaFechada] = await trx('comandas').where('id', id).update({
                status: 'Paga',
                metodo_pagamento: metodoPagamento.nome,
                fechado_em: trx.fn.now()
            }).returning('*');

            await trx('caixas_movimentacoes').insert({
                caixa_id: comanda.caixa_id,
                tipo: 'ENTRADA',
                categoria: 'VENDA',
                valor: comanda.valor_total,
                forma_pagamento: metodoPagamento.nome,
                comanda_id: comanda.id,
                observacao: `Venda da Comanda #${comanda.id}`,
                usuario_id: contextoReq?.usuarioId || null
            });

            await trx('mesas').where('id', comanda.mesa_id).update({ status: 'Livre' });
            await revogarSessoesPublicas(trx, comanda.id);

            await trx('logs').insert({
                tipo: 'ACAO',
                usuario_id: contextoReq?.usuarioId || null,
                metodo: contextoReq?.reqMethod || 'API',
                endpoint: contextoReq?.reqUrl,
                acao: 'COMANDAS.FECHAR',
                descricao: `Comanda ${id} recebida. Valor: R$ ${Number(comanda.valor_total).toFixed(2)}. Pagamento: ${metodoPagamento.nome}.`,
                payload: JSON.stringify({ dados: { metodo_pagamento: metodoPagamento.nome, valor_total: comanda.valor_total, caixa_id: comanda.caixa_id }, contexto: { ip: contextoReq?.ip } })
            });

            await trx.commit();

            await executarNotificacaoPosCommit(
                () => notificacoesService.resolverContaSolicitada(comanda.id)
            );

            emitirPublico(comanda.mesa_id, 'sessao_encerrada', {
                motivo: 'comanda_paga',
                comanda_id: Number(comanda.id)
            });
            invalidarSockets({ mesaId: comanda.mesa_id });
            emitirComanda(comanda.id, 'comanda_paga');

            return comandaFechada;

        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }

    async cancelar(id, contextoReq, reposicao = {}) {
        const { repor_estoque, motivo } = validarReposicao(reposicao);
        const trx = await connection.transaction();

        try {
            const comanda = await trx('comandas').where('id', id).whereNull('deletado_em').forUpdate().first();

            if (!comanda) lancarErro('Comanda não encontrada.', 404);
            if (comanda.status === 'Paga') lancarErro('Uma comanda paga não pode ser cancelada.', 400);
            if (comanda.status === 'Cancelada') lancarErro('Esta comanda já está cancelada.', 400);

            // Cancelamento global repõe somente itens ainda pendentes, mediante confirmação explícita.
            if (repor_estoque) {
                const pendentes = await trx('itens_comanda').where({comanda_id:comanda.id,status_pedido:'Pendente'})
                    .whereNull('deletado_em').orderBy('id').forUpdate();
                await devolverEstoqueComanda(trx,pendentes,contextoReq?.usuarioId,motivo);
            }
            await trx('comandas').where('id', id).update({ status: 'Cancelada', fechado_em: trx.fn.now() });

            await trx('mesas').where('id', comanda.mesa_id).update({ status: 'Livre' });
            await revogarSessoesPublicas(trx, comanda.id);

            await trx('logs').insert({
                tipo: 'ACAO',
                usuario_id: contextoReq?.usuarioId || null,
                metodo: contextoReq?.reqMethod || 'API',
                endpoint: contextoReq?.reqUrl,
                acao: 'COMANDAS.CANCELAR',
                descricao: `Comanda ${id} cancelada. Mesa liberada.`,
                payload: JSON.stringify({ dados: { repor_estoque, motivo }, contexto: { ip: contextoReq?.ip } })
            });

            await trx.commit();

            await executarNotificacaoPosCommit(
                () => notificacoesService.resolverContaSolicitada(comanda.id)
            );

            emitirPublico(comanda.mesa_id, 'sessao_encerrada', {
                motivo: 'comanda_cancelada',
                comanda_id: Number(comanda.id)
            });
            invalidarSockets({ mesaId: comanda.mesa_id });
            emitirComanda(comanda.id, 'comanda_cancelada');

        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }
}

export default new ComandasService();
