import connection from '../../database/connection.js';

import lancarErro from '../../utils/error.utils.js';

class CategoriasService {

    async listarParaAdmin({ search = '', excluidos = 'mixed', page = 1, limit = 10, sort = 'id', order = 'ASC' }) {
        const paginaAtual = Number(page) || 1;
        const limitePorPagina = Number(limit) || 10;
        const offset = (paginaAtual - 1) * limitePorPagina;

        const queryBuilder = connection('categorias_produtos')
            .select('id', 'nome', 'descricao', 'ativo', 'criado_em');

        const countBuilder = connection('categorias_produtos')
            .count('id as total');

        // Filtro de Status para o Admin
        if (excluidos === 'false') {
            queryBuilder.where('ativo', true);
            countBuilder.where('ativo', true);
        } else if (excluidos === 'true') {
            queryBuilder.where('ativo', false);
            countBuilder.where('ativo', false);
        }

        // Busca Avançada
        if (search) {
            const termoNumerico = parseInt(search, 10);
            const isTermoUmNumero = !isNaN(termoNumerico);

            const buscaAvancada = function () {
                this.where('nome', 'ilike', `%${search}%`)
                    .orWhere('descricao', 'ilike', `%${search}%`);

                if (isTermoUmNumero) {
                    this.orWhere('id', termoNumerico);
                }
            };

            queryBuilder.where(buscaAvancada);
            countBuilder.where(buscaAvancada);
        }

        const [categorias, [{ total }]] = await Promise.all([
            queryBuilder
                .orderBy(sort, order)
                .limit(limitePorPagina)
                .offset(offset),
            countBuilder
        ]);

        return {
            data: categorias,
            meta: {
                total_registros: parseInt(total, 10),
                pagina_atual: paginaAtual,
                limite_por_pagina: limitePorPagina,
                totalPages: Math.ceil(total / limitePorPagina)
            }
        };
    }

    async listarParaCliente() {
    // Busca apenas o essencial, sempre ativas, ordenadas alfabeticamente
    const categorias = await connection('categorias_produtos')
        .select('id', 'nome', 'descricao')
        .where('ativo', true)
        .orderBy('nome', 'asc');

    // Retorna direto o array, sem o objeto "meta" de paginação, para ficar leve
    return categorias; 
}

    async listarPorId(categoriaId) {

        const categoria = await connection('categorias_produtos')
            .where('id', categoriaId)
            .first()

        if (!categoria) {
            lancarErro('Categoria de produtos não encontrada', 404);
        }

        return categoria;
    }

    async criar({ nome, descricao }, contextoReq) {

        const categoriaExistente = await connection('categorias_produtos')
            .where('nome', nome)
            .first();

        if (categoriaExistente) {
            lancarErro(409, 'Categoria já existe');
        }

        const [novaCategoria] = await connection('categorias_produtos')
            .insert({
                nome,
                descricao
            })
            .returning(['id', 'nome', 'descricao', 'criado_em']);

        await connection('logs').insert({
            tipo: 'ACAO',
            usuario_id: contextoReq.usuarioId,
            metodo: contextoReq.reqMethod,
            endpoint: contextoReq.reqUrl,
            acao: 'CATEGORIAS.CRIAR',
            descricao: `Nova categoria cadastrada: ${novaCategoria.nome} (ID: ${novaCategoria.id})`,
            payload: JSON.stringify({
                categoria_criada_id: novaCategoria.id,
                contexto: {
                    ip: contextoReq.ip,
                    user_agent: contextoReq.userAgent
                }
            })
        });

        return novaCategoria;
    }

    async editar({ nome, descricao, ativo }, categoriaId, contextoReq) {
        const trx = await connection.transaction();

        try {
            // 1. Busca a categoria dentro da transação
            const categoriaExistente = await trx('categorias_produtos')
                .where({ id: categoriaId })
                .first();

            if (!categoriaExistente) {
                lancarErro('Categoria não encontrada', 404);
            }

            // 2. Validação de nome único (case-insensitive com ilike)
            let nomeTratado = categoriaExistente.nome;
            if (nome && nome.trim().toLowerCase() !== categoriaExistente.nome.toLowerCase()) {
                nomeTratado = nome.trim();

                const nomeEmUso = await trx('categorias_produtos')
                    .where('nome', 'ilike', nomeTratado)
                    .first();

                if (nomeEmUso) {
                    lancarErro('Já existe outra categoria cadastrada com este nome.', 400);
                }
            }

            // 3. Monta o objeto de atualização
            const atualizacoes = {
                nome: nomeTratado,
                descricao: descricao !== undefined ? descricao : categoriaExistente.descricao,
                atualizado_em: connection.fn.now() // Atualiza o carimbo de tempo
            };

            // 4. NOVA REGRA: Se o frontend enviou o campo "ativo", nós sincronizamos o "deletado_em"
            if (ativo !== undefined) {
                atualizacoes.ativo = ativo;

                // Só mexe no deletado_em se o status realmente estiver mudando
                if (ativo !== categoriaExistente.ativo) {
                    atualizacoes.deletado_em = ativo ? null : connection.fn.now();
                }
            }

            // 5. Salva as atualizações no banco
            await trx('categorias_produtos')
                .where({ id: categoriaId })
                .update(atualizacoes);


            await trx('logs').insert({
                tipo: 'ACAO',
                usuario_id: contextoReq.usuarioId, // Quem fez a ação
                metodo: contextoReq.reqMethod,
                endpoint: contextoReq.reqUrl,
                acao: 'CATEGORIAS.EDITAR',
                descricao: `Categoria atualizada: ${categoriaId}`,
                payload: JSON.stringify({
                    atualizacoes: {
                        ...atualizacoes,
                        // Gera a data e hora exatas no formato de texto seguro para o JSON
                        atualizado_em: new Date().toISOString(),
                        deletado_em: atualizacoes.deletado_em ? new Date().toISOString() : null
                    },
                    contexto: {
                        ip: contextoReq.ip,
                        user_agent: contextoReq.userAgent
                    }
                })
            });

            // 7. Efetiva a transação
            await trx.commit();

            // 8. Busca os dados atualizados para retornar
            const categoriaAtualizada = await connection('categorias_produtos')
                .where({ id: categoriaId })
                .first();

            return categoriaAtualizada;

        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }

    async alterarStatus(categoriaId, ativo, contextoReq) {

        const trx = await connection.transaction();

        try {

            const categoriaExistente = await trx('categorias_produtos')
                .where('id', categoriaId)
                .first();

            if (!categoriaExistente) {
                lancarErro('Categoria de produtos não encontrada', 404);
            }

            if (categoriaExistente.ativo === ativo) {
                lancarErro(`A categoria já está ${ativo ? 'ativa' : 'inativa'}`, 400)
            }

            const atualizacoes = {
                ativo: ativo,
                deletado_em: ativo ? null : connection.fn.now()
            }

            await trx('categorias_produtos')
                .where({ id: categoriaId })
                .update(atualizacoes);

            if (contextoReq && contextoReq.usuarioId) {
                await trx('logs').insert({
                    tipo: 'ACAO',
                    usuario_id: contextoReq.usuarioId,
                    metodo: contextoReq.reqMethod,
                    endpoint: contextoReq.reqUrl,
                    acao: ativo ? 'CATEGORIAS.ATIVAR' : 'CATEGORIAS.INATIVAR',
                    descricao: `Status da categoria ${categoriaId} alterado para ${ativo}`,
                    payload: JSON.stringify({
                        contexto: { ip: contextoReq.ip, user_agent: contextoReq.userAgent }
                    })
                });
            }

            await trx.commit();

            const categoriaAtualizada = await connection('categorias_produtos')
                .where({ id: categoriaId })
                .first();

            return categoriaAtualizada;


        } catch (error) {
            await trx.rollback();
            throw error;
        }

    }

}

export default new CategoriasService();