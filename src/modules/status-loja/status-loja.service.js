import connection from "../../database/connection.js";
import lancarErro from "../../utils/error.utils.js";

class StatusLojaService {

    /**
     * Busca o registro único que controla o funcionamento do estabelecimento.
     * A validação fica centralizada para ser reutilizada pelo middleware e controllers.
     */
    async buscarRegistro(queryBuilder = connection, bloquearRegistro = false) {
        let query = queryBuilder('status_loja')
            .orderBy('id', 'asc');

        // O bloqueio evita duas alterações simultâneas sobre o mesmo status.
        if (bloquearRegistro) query = query.forUpdate();

        const status = await query.first();

        if (!status) {
            lancarErro('Status da loja não configurado no banco de dados.', 404);
        }

        return status;
    }

    /**
     * Resposta pública enxuta utilizada pelo cardápio e outras telas sem autenticação.
     */
    async buscarPublico() {
        const status = await this.buscarRegistro();

        return {
            esta_aberta: status.esta_aberta,
            status: status.esta_aberta ? 'Aberto' : 'Fechado',
            atualizado_em: status.atualizado_em
        };
    }

    /**
     * Resposta administrativa com histórico e usuário da última alteração.
     */
    async buscarConfiguracoes() {
        const status = await connection('status_loja as sl')
            .leftJoin('usuarios as u', 'sl.alterado_por', 'u.id')
            .select(
                'sl.id',
                'sl.esta_aberta',
                'sl.aberto_em',
                'sl.fechado_em',
                'sl.motivo_fechamento',
                'sl.criado_em',
                'sl.atualizado_em',
                'u.id as alterado_por_id',
                'u.nome as alterado_por_nome'
            )
            .orderBy('sl.id', 'asc')
            .first();

        if (!status) {
            lancarErro('Status da loja não configurado no banco de dados.', 404);
        }

        return {
            id: status.id,
            esta_aberta: status.esta_aberta,
            status: status.esta_aberta ? 'Aberto' : 'Fechado',
            aberto_em: status.aberto_em,
            fechado_em: status.fechado_em,
            motivo_fechamento: status.motivo_fechamento,
            criado_em: status.criado_em,
            atualizado_em: status.atualizado_em,
            alterado_por: status.alterado_por_id
                ? {
                    id: status.alterado_por_id,
                    nome: status.alterado_por_nome
                }
                : null
        };
    }

    /**
     * Regra reutilizável por rotas comerciais. Quando a loja está fechada,
     * somente novas comandas e novos consumos são bloqueados; consultas,
     * pagamentos e finalizações continuam disponíveis.
     */
    async garantirAberta() {
        const status = await this.buscarRegistro();

        if (!status.esta_aberta) {
            lancarErro(
                'O estabelecimento está fechado no momento. Novos pedidos não podem ser realizados.',
                403
            );
        }

        return status;
    }

    /**
     * Abre ou fecha o estabelecimento dentro de uma transação e registra auditoria.
     */
    async alterarStatus({ esta_aberta: aberto, motivo }, contextoReq = {}) {
        const trx = await connection.transaction();

        try {
            const statusAtual = await this.buscarRegistro(trx, true);

            if (statusAtual.esta_aberta === aberto) {
                lancarErro(`O estabelecimento já está ${aberto ? 'aberto' : 'fechado'}.`, 400);
            }

            const agora = trx.fn.now();
            const dadosAtualizacao = {
                esta_aberta: aberto,
                alterado_por: contextoReq.usuarioId || null
            };

            if (aberto) {
                dadosAtualizacao.aberto_em = agora;
                dadosAtualizacao.motivo_fechamento = null;
            } else {
                dadosAtualizacao.fechado_em = agora;
                dadosAtualizacao.motivo_fechamento = motivo?.trim() || null;
            }

            await trx('status_loja')
                .where({ id: statusAtual.id })
                .update(dadosAtualizacao);

            const acao = aberto ? 'ESTABELECIMENTO_ABERTO' : 'ESTABELECIMENTO_FECHADO';

            await trx('logs').insert({
                tipo: 'SISTEMA',
                usuario_id: contextoReq.usuarioId || null,
                metodo: contextoReq.reqMethod,
                endpoint: contextoReq.reqUrl,
                acao,
                descricao: `Estabelecimento ${aberto ? 'ABERTO' : 'FECHADO'} pelo usuário.`,
                payload: JSON.stringify({
                    status_anterior: statusAtual.esta_aberta,
                    novo_status: aberto,
                    motivo: aberto ? null : dadosAtualizacao.motivo_fechamento,
                    contexto: {
                        ip: contextoReq.ip,
                        user_agent: contextoReq.userAgent
                    }
                })
            });

            await trx.commit();
        } catch (error) {
            await trx.rollback();
            throw error;
        }

        // A leitura final ocorre fora da transação já concluída.
        return await this.buscarConfiguracoes();
    }
}

export default new StatusLojaService();
