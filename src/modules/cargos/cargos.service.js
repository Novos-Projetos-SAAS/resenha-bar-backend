import connection from '../../database/connection.js'

import lancarErro from '../../utils/error.utils.js'

import { invalidarSockets } from '../../realtime/socket-invalidation.js';

class CargosService {

    async criar({ nome, descricao }, contextoReq) {

        const trx = await connection.transaction();

        try {

            const nomeFormatado = nome.trim();

            const cargoExistente = await trx('cargos')
                .whereRaw('LOWER(nome) = ?', nomeFormatado.toLowerCase())
                .first();

            if (cargoExistente) {
                lancarErro('Já existe um cargo cadastrado com este nome.', 400);
            }

            const [novoCargo] = await trx('cargos')
                .insert({
                    nome: nomeFormatado,
                    descricao: descricao ? descricao.trim() : null
                })
                .returning('*');

            await trx('logs').insert({
                tipo: 'ACAO',
                usuario_id: contextoReq.usuarioId,
                metodo: contextoReq.reqMethod,
                endpoint: contextoReq.reqUrl,
                acao: 'CARGOS.CRIAR',
                descricao: `Cargo criado: ${novoCargo.id} - ${nomeFormatado}`,
                payload: JSON.stringify({
                    dados_inseridos: { nome: nomeFormatado, descricao },
                    contexto: { ip: contextoReq.ip, user_agent: contextoReq.userAgent }
                })
            });


            await trx.commit();

            return novoCargo;

        } catch (error) {   

            await trx.rollback();
            throw error;
        }

    }

    async listarTodos({ termo, ativo, pagina = 1, limite = 10 }) {
        const offset = (pagina - 1) * limite;

        const queryBuilder = connection('cargos').select('id', 'nome', 'descricao', 'ativo', 'criado_em');
        const countBuilder = connection('cargos').count('id as total');

        if (ativo !== undefined) {
            queryBuilder.where('ativo', ativo);
            countBuilder.where('ativo', ativo);
        }

        if (termo) {
            const busca = function() {
                this.where('nome', 'ilike', `%${termo}%`)
                    .orWhere('descricao', 'ilike', `%${termo}%`);
            };
            
            queryBuilder.where(busca);
            countBuilder.where(busca);
        }

        const [cargos, [{ total }]] = await Promise.all([
            queryBuilder.limit(limite).offset(offset).orderBy('nome', 'asc'),
            countBuilder
        ]);

        return {
            cargos,
            paginacao: {
                total_registros: parseInt(total, 10),
                pagina_atual: pagina,
                limite_por_pagina: limite,
                total_paginas: Math.ceil(total / limite)
            }
        };
    }

    async listarPorId(id) {
        const cargo = await connection('cargos')
            .select('id', 'nome', 'descricao', 'ativo', 'criado_em', 'atualizado_em')
            .where({ id })
            .first();

        if (!cargo) {
            lancarErro('Cargo não encontrado.', 404);
        }

        return cargo;
    }

    async editar(id, { nome, descricao }, contextoReq) {
        const trx = await connection.transaction();

        try {
            const cargoExistente = await trx('cargos').where({ id }).first();

            if (!cargoExistente) {
                lancarErro('Cargo não encontrado.', 404);
            }

            const atualizacoes = {};

            if (nome !== undefined) {
                const nomeFormatado = nome.trim();
                
                if (nomeFormatado.toLowerCase() !== cargoExistente.nome.toLowerCase()) {
                    const nomeEmUso = await trx('cargos')
                        .whereRaw('LOWER(nome) = ?', nomeFormatado.toLowerCase())
                        .first();

                    if (nomeEmUso) {
                        lancarErro('Já existe outro cargo com este nome.', 400);
                    }
                }
                atualizacoes.nome = nomeFormatado;
            }

            if (descricao !== undefined) {
                atualizacoes.descricao = descricao.trim();
            }

            // A Trigger do banco cuida do atualizado_em
            await trx('cargos')
                .where({ id })
                .update(atualizacoes);

            await trx('logs').insert({
                tipo: 'ACAO',
                usuario_id: contextoReq.usuarioId,
                metodo: contextoReq.reqMethod,
                endpoint: contextoReq.reqUrl,
                acao: 'CARGOS.EDITAR',
                descricao: `Cargo editado: ${id}`,
                payload: JSON.stringify({
                    atualizacoes,
                    contexto: { ip: contextoReq.ip, user_agent: contextoReq.userAgent }
                })
            });

            await trx.commit();
            invalidarSockets({ cargoId: id });

            return await connection('cargos').where({ id }).first();
        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }

    async inativar(id, contextoReq) {
        const trx = await connection.transaction();

        try {
            const cargo = await trx('cargos').where({ id }).first();

            if (!cargo) lancarErro('Cargo não encontrado.', 404);
            if (!cargo.ativo) lancarErro('Cargo já inativo.', 400);

            await trx('cargos')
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
                acao: 'CARGOS.INATIVAR',
                descricao: `Cargo inativado: ${id} - ${cargo.nome}`,
                payload: JSON.stringify({ contexto: { ip: contextoReq.ip, user_agent: contextoReq.userAgent } })
            });

            await trx.commit();
            invalidarSockets({ cargoId: id });
        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }

    async reativar(id, contextoReq) {
        const trx = await connection.transaction();

        try {
            const cargo = await trx('cargos').where({ id }).first();

            if (!cargo) lancarErro('Cargo não encontrado.', 404);
            if (cargo.ativo) lancarErro('Cargo já ativo.', 400);

            await trx('cargos')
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
                acao: 'CARGOS.REATIVAR',
                descricao: `Cargo reativado: ${id} - ${cargo.nome}`,
                payload: JSON.stringify({ contexto: { ip: contextoReq.ip, user_agent: contextoReq.userAgent } })
            });

            await trx.commit();
            invalidarSockets({ cargoId: id });
        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }

}

export default new CargosService();
