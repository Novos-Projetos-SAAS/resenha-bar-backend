import connection from '../../database/connection.js';

import lancarErro from '../../utils/error.utils.js';

class MetodosPagamentoService {
    async criar({ nome }, contextoReq) {
        const trx = await connection.transaction();

        try {
            const nomeFormatado = nome.trim();

            const metodoExistente = await trx('metodos_pagamento')
                .whereRaw('LOWER(nome) = ?', nomeFormatado.toLowerCase())
                .first();

            if (metodoExistente) {
                lancarErro('Já existe um método de pagamento com este nome.', 400);
            }

            const [novoMetodo] = await trx('metodos_pagamento')
                .insert({ nome: nomeFormatado })
                .returning('*');

            await trx('logs').insert({
                tipo: 'ACAO',
                usuario_id: contextoReq.usuarioId,
                metodo: contextoReq.reqMethod,
                endpoint: contextoReq.reqUrl,
                acao: 'METODOS_PAGAMENTO.CRIAR',
                descricao: `Método criado: ${novoMetodo.id} - ${nomeFormatado}`,
                payload: JSON.stringify({
                    dados_inseridos: { nome: nomeFormatado },
                    contexto: { ip: contextoReq.ip, user_agent: contextoReq.userAgent }
                })
            });

            await trx.commit();
            return novoMetodo;
        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }

    async listarTodos({ termo, ativo, pagina = 1, limite = 10 }) {
        const offset = (pagina - 1) * limite;

        const queryBuilder = connection('metodos_pagamento')
            .select('id', 'nome', 'ativo', 'criado_em');

        const countBuilder = connection('metodos_pagamento')
            .count('id as total');

        // Filtro de status (ativo/inativo)
        if (ativo !== undefined) {
            queryBuilder.where('ativo', ativo);
            countBuilder.where('ativo', ativo);
        }

        // Busca por termo (nome do método)
        if (termo) {
            const busca = function() {
                this.where('nome', 'ilike', `%${termo}%`);
            };
            
            queryBuilder.where(busca);
            countBuilder.where(busca);
        }

        // Executa as duas queries simultaneamente
        const [metodos, [{ total }]] = await Promise.all([
            queryBuilder.limit(limite).offset(offset).orderBy('id', 'asc'),
            countBuilder
        ]);

        return {
            metodos,
            paginacao: {
                total_registros: parseInt(total, 10),
                pagina_atual: pagina,
                limite_por_pagina: limite,
                total_paginas: Math.ceil(total / limite)
            }
        };
    }

    async listarPorId(id) {
        const metodo = await connection('metodos_pagamento')
            .select('id', 'nome', 'ativo', 'criado_em', 'atualizado_em')
            .where({ id })
            .first();

        if (!metodo) {
            lancarErro('Método de pagamento não encontrado.', 404);
        }

        return metodo;
    }

    async editar(id, { nome }, contextoReq) {
        const trx = await connection.transaction();

        try {
            const metodoExistente = await trx('metodos_pagamento').where({ id }).first();

            if (!metodoExistente) {
                lancarErro('Método de pagamento não encontrado.', 404);
            }

            const nomeFormatado = nome.trim();

            if (nomeFormatado.toLowerCase() !== metodoExistente.nome.toLowerCase()) {
                const nomeEmUso = await trx('metodos_pagamento')
                    .whereRaw('LOWER(nome) = ?', nomeFormatado.toLowerCase())
                    .first();

                if (nomeEmUso) {
                    lancarErro('Já existe outro método de pagamento com este nome.', 400);
                }
            }

            // Atualização limpa (a Trigger cuida do atualizado_em)
            await trx('metodos_pagamento')
                .where({ id })
                .update({ nome: nomeFormatado });

            await trx('logs').insert({
                tipo: 'ACAO',
                usuario_id: contextoReq.usuarioId,
                metodo: contextoReq.reqMethod,
                endpoint: contextoReq.reqUrl,
                acao: 'METODOS_PAGAMENTO.EDITAR',
                descricao: `Método editado: ${id}`,
                payload: JSON.stringify({
                    atualizacoes: { nome: nomeFormatado },
                    contexto: { ip: contextoReq.ip, user_agent: contextoReq.userAgent }
                })
            });

            await trx.commit();

            return await connection('metodos_pagamento').where({ id }).first();
        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }

    async inativar(id, contextoReq) {
        const trx = await connection.transaction();

        try {
            const metodo = await trx('metodos_pagamento').where({ id }).first();

            if (!metodo) lancarErro('Método não encontrado.', 404);
            if (!metodo.ativo) lancarErro('Método já inativo.', 400);

            await trx('metodos_pagamento')
                .where({ id })
                .update({ 
                    ativo: false,
                    deletado_em: connection.fn.now() 
                });

            await trx('logs').insert({
                tipo: 'ACAO',
                usuario_id: contextoReq.usuarioId,
                metodo: contextoReq.reqMethod,
                endpoint: contextoReq.reqUrl,
                acao: 'METODOS_PAGAMENTO.INATIVAR',
                descricao: `Método inativado: ${id} - ${metodo.nome}`,
                payload: JSON.stringify({ contexto: { ip: contextoReq.ip, user_agent: contextoReq.userAgent } })
            });

            await trx.commit();
        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }

    async reativar(id, contextoReq) {
        const trx = await connection.transaction();

        try {
            const metodo = await trx('metodos_pagamento').where({ id }).first();

            if (!metodo) lancarErro('Método não encontrado.', 404);
            if (metodo.ativo) lancarErro('Método já ativo.', 400);

            await trx('metodos_pagamento')
                .where({ id })
                .update({ 
                    ativo: true,
                    deletado_em: null 
                });

            await trx('logs').insert({
                tipo: 'ACAO',
                usuario_id: contextoReq.usuarioId,
                metodo: contextoReq.reqMethod,
                endpoint: contextoReq.reqUrl,
                acao: 'METODOS_PAGAMENTO.REATIVAR',
                descricao: `Método reativado: ${id} - ${metodo.nome}`,
                payload: JSON.stringify({ contexto: { ip: contextoReq.ip, user_agent: contextoReq.userAgent } })
            });

            await trx.commit();
        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }
}

export default new MetodosPagamentoService();