import connection from '../../database/connection.js';

import { hashPassword } from '../../utils/password.utils.js';
import lancarErro from '../../utils/error.utils.js';

import { invalidarSockets } from '../../realtime/socket-invalidation.js';

class UsuariosService {

    async listarTodos({ termo, ativo, pagina = 1, limite = 10 }) {

        const offset = (pagina - 1) * limite;

        const queryBuilder = connection('usuarios')
            .join('cargos', 'usuarios.cargo_id', 'cargos.id')
            .select('usuarios.id', 'usuarios.nome', 'usuarios.email', 'cargos.nome as cargo', 'usuarios.ativo', 'usuarios.criado_em');

        const countBuilder = connection('usuarios')
            .count('id as total');

        if (ativo !== undefined) {
            // 🟢 Prefixado com 'usuarios.' para evitar ambiguidade
            queryBuilder.where('usuarios.ativo', ativo);
            countBuilder.where('usuarios.ativo', ativo);
        }

        if (termo) {
            const termoNumerico = parseInt(termo, 10);
            const isTermoUmNumero = !isNaN(termoNumerico);

            const buscaAvancada = function () {
                // 🟢 CORRIGIDO: Explicita que a busca é em 'usuarios.nome' e 'usuarios.email'
                this.where('usuarios.nome', 'ilike', `%${termo}%`)
                    .orWhere('usuarios.email', 'ilike', `%${termo}%`);

                if (isTermoUmNumero) {
                    // 🟢 CORRIGIDO: Explicita que a busca por ID é em 'usuarios.id'
                    this.orWhere('usuarios.id', termoNumerico);
                }
            };

            queryBuilder.andWhere(buscaAvancada);
            countBuilder.andWhere(buscaAvancada);
        }

        const [usuarios, [{ total }]] = await Promise.all([
            queryBuilder
                .orderBy('usuarios.id', 'desc') // 🟢 Garantido a ordenação explícita por usuarios.id
                .limit(limite)
                .offset(offset),
            countBuilder
        ]);

        return {
            usuarios,
            paginacao: {
                pagina_atual: pagina,
                limite_por_pagina: limite,
                total_registros: parseInt(total, 10),
                total_paginas: Math.ceil(total / limite)
            }
        };
}

    async listarPorId({ usuarioId }) {
        const usuario = await connection('usuarios')
            .select('id', 'nome', 'email', 'cargo_id', 'ativo', 'criado_em')
            .where({ id: usuarioId })
            .first();

        if (!usuario) {
            lancarErro('Usuário não encontrado', 404);
        }

        delete usuario.senha_hash; // Remove a senha antes de enviar para o front

        return usuario;
    }


    async criar({ nome, email, senha, cargo_id }, contextoReq) {

        const trx = await connection.transaction();
        try {
            // Verifica se o email já está em uso
            const usuarioExistente = await trx('usuarios')
                .where({ email })
                .first();

            if (usuarioExistente) {
                lancarErro('Email já está em uso', 409);
            }

            const senha_hash = await hashPassword(senha);

            const [novoUsuario] = await trx('usuarios').insert({
                nome,
                email,
                senha_hash,
                cargo_id,
                ativo: true
            }).returning(['id', 'nome', 'email', 'cargo_id', 'ativo', 'criado_em']);

            await trx('logs').insert({
                tipo: 'ACAO',
                usuario_id: novoUsuario.id,
                metodo: contextoReq.reqMethod,
                endpoint: contextoReq.reqUrl,
                acao: 'USUARIOS.CRIAR',
                descricao: `Novo usuário cadastrado: ${novoUsuario.nome} (ID: ${novoUsuario.id})`,
                payload: JSON.stringify({
                    usuario_criado_id: novoUsuario.id,
                    cargo_id: novoUsuario.cargo_id,
                    contexto: {
                        ip: contextoReq.ip,
                        user_agent: contextoReq.userAgent
                    }
                })
            });

            await trx.commit();

            return novoUsuario;

        } catch (error) {

            await trx.rollback();

            throw error;
        }
    }

    async editar({ nome, email, senha, cargo_id, ativo }, usuarioId, contextoReq) {
        if (ativo !== undefined && typeof ativo !== 'boolean') {
            lancarErro('Status inválido.', 400);
        }
        if (ativo === false) {
            if (contextoReq.usuarioId == null) {
                lancarErro('Usuário não autenticado.', 401);
            }
            if (Number(contextoReq.usuarioId) === Number(usuarioId)) {
                lancarErro('Você não pode inativar seu próprio usuário.', 403);
            }
        }

        const trx = await connection.transaction();

        try {
            const usuarioExistente = await trx('usuarios')
                .where({ id: usuarioId })
                .first();

            if (!usuarioExistente) {
                lancarErro('Usuário não encontrado', 404);
            }

            let emailTratado = usuarioExistente.email;
            if (email && email.toLowerCase().trim() !== usuarioExistente.email) {
                emailTratado = email.toLowerCase().trim();

                const emailEmUso = await trx('usuarios')
                    .where({ email: emailTratado })
                    .first();

                if (emailEmUso) {
                    lancarErro('Este e-mail já está sendo usado por outro usuário.', 400);
                }
            }

            const atualizacoes = {
                nome: nome || usuarioExistente.nome,
                email: emailTratado,
                cargo_id: cargo_id || usuarioExistente.cargo_id
            };

            // NOVA REGRA: Se o frontend enviou o campo "ativo", nós sincronizamos o "deletado_em"
            if (ativo !== undefined) {
                atualizacoes.ativo = ativo;

                // Só mexe no deletado_em se o status realmente estiver mudando
                if (ativo !== usuarioExistente.ativo) {
                    atualizacoes.deletado_em = ativo ? null : connection.fn.now();
                }
            }

            if (senha) {
                atualizacoes.senha_hash = await hashPassword(senha);
            }

            const [usuarioAtualizado] = await trx('usuarios')
                .where({ id: usuarioId })
                .update(atualizacoes)
                .returning(['id', 'nome', 'email', 'cargo_id', 'ativo', 'criado_em', 'deletado_em']);

            // Registra somente valores persistidos, nunca objetos SQL do Knex.
            const { senha_hash, deletado_em, ...dadosAuditaveis } = atualizacoes;
            if (Object.hasOwn(atualizacoes, 'deletado_em')) {
                dadosAuditaveis.deletado_em = usuarioAtualizado.deletado_em;
            }

            await trx('logs').insert({
                tipo: 'ACAO',
                usuario_id: contextoReq.usuarioId || usuarioId, // Quem fez a ação
                metodo: contextoReq.reqMethod,
                endpoint: contextoReq.reqUrl,
                acao: 'USUARIOS.EDITAR',
                descricao: `Usuário atualizado: ${usuarioId}`,
                payload: JSON.stringify({
                    atualizacoes: dadosAuditaveis, // Não salva hash nem objetos SQL no log
                    contexto: { ip: contextoReq.ip, user_agent: contextoReq.userAgent }
                })
            });

            await trx.commit();
            invalidarSockets({ usuarioId });

            return usuarioAtualizado;

        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }

    async alterarStatus(usuarioId, ativo, contextoReq) {
        if (ativo !== undefined && typeof ativo !== 'boolean') {
            lancarErro('Status inválido.', 400);
        }
        if (ativo === false) {
            if (contextoReq.usuarioId == null) {
                lancarErro('Usuário não autenticado.', 401);
            }
            if (Number(contextoReq.usuarioId) === Number(usuarioId)) {
                lancarErro('Você não pode inativar seu próprio usuário.', 403);
            }
        }

        const trx = await connection.transaction();

        try {

            const usuarioExistente = await trx('usuarios')
                .where({ id: usuarioId })
                .first();

            if (!usuarioExistente) {
                lancarErro('Usuário não encontrado', 404);
            }

            if (usuarioExistente.ativo === ativo) {
                lancarErro(`O usuário já está ${ativo ? 'ativo' : 'inativo'}.`, 400);
            }

            const atualizacoes = {
                ativo,
                deletado_em: ativo ? null : connection.fn.now()
            };

            await trx('usuarios')
                .where({ id: usuarioId })
                .update(atualizacoes);

            await trx('logs').insert({
                tipo: 'ACAO',
                usuario_id: contextoReq.usuarioId || usuarioId, // Quem apertou o botão
                metodo: contextoReq.reqMethod,
                endpoint: contextoReq.reqUrl,
                acao: ativo ? 'USUARIOS.ATIVAR' : 'USUARIOS.INATIVAR',
                descricao: `Status do usuário ${usuarioId} alterado para ${ativo}`,
                payload: JSON.stringify({
                    contexto: {
                        ip: contextoReq.ip,
                        user_agent: contextoReq.userAgent
                    }
                })
            });

            await trx.commit();
            invalidarSockets({ usuarioId });

            const usuarioAtualizado = await connection('usuarios')
                .where({ id: usuarioId })
                .first();

            // Remove a senha antes de enviar para o front
            delete usuarioAtualizado.senha_hash;

            return usuarioAtualizado;

        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }
}

export default new UsuariosService();