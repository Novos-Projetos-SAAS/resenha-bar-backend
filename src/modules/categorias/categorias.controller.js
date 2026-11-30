import categoriasService from "./categorias.service.js";

class CategoriasController {

    async listarAdmin(req, res, next) {
        try {
            const { search, excluidos, page, limit, sort, order } = req.query;

            const resultado = await categoriasService.listarParaAdmin({
                search, excluidos, page, limit, sort, order
            });

            res.status(200).json(resultado);
        } catch (error) {
            next(error);
        }
    };

    // Para a rota pública ou do aplicativo do cliente
    async listarCliente(req, res, next) {
        try {
            const resultado = await categoriasService.listarParaCliente();

            // Retorna direto os dados para facilitar o map() no frontend do cliente
            res.status(200).json(resultado);
        } catch (error) {
            next(error);
        }
    };

    async listarPorId(req, res, next) {

        try {

            const { id } = req.params;

            const categoria = await categoriasService.listarPorId(id);

            return res.status(200).json({
                status: 'success',
                message: 'Categoria encontrada com sucesso',
                data: categoria
            });
        } catch (error) {
            next(error);
        }

    }

    async criar(req, res, next) {

        try {

            const { nome, descricao } = req.body;

            if (!nome || !descricao) {
                lancarErro(400, 'Preencha todos os campos corretamente', 400);
            }

            const novaCategoria = await categoriasService.criar({ nome, descricao }, req.contexto);

            return res.status(201).json({
                status: 'success',
                message: 'Categoria criada com sucesso',
                data: novaCategoria
            });
        } catch (error) {
            next(error);
        }
    }

    async editar(req, res, next) {
        try {
            const categoriaId = req.params.id;
            const { nome, descricao, ativo } = req.body;

            if (!nome && descricao === undefined && ativo === undefined) {
                return res.status(400).json({
                    status: 'error',
                    message: 'Nenhum dado fornecido para atualização.'
                });
            }

            // Injeta o ID de quem está fazendo a alteração no contexto
            req.contexto.usuarioId = req.usuario?.id;

            // Passa os dados no novo padrão para o Service
            const categoria = await categoriasService.editar(
                { nome, descricao, ativo },
                categoriaId,
                req.contexto
            );

            return res.status(200).json({
                status: 'success',
                message: 'Categoria atualizada com sucesso.',
                data: { categoria }
            });
        } catch (error) {
            next(error);
        }
    }


    async inativar(req, res, next) {

        try {

            const { id } = req.params;

            req.contexto.usuarioId = req.usuario?.id;

            const categoria = await categoriasService.alterarStatus(id, false, req.contexto);

            return res.status(200).json({
                status: 'success',
                message: 'Categoria inativa com sucesso',
                data: { categoria }
            })
        } catch (error) {
            next(error);
        }

    }

    async reativar(req, res, next) {

        try {

            const { id } = req.params;

            req.contexto.usuarioId = req.usuario?.id;

            const categoria = await categoriasService.alterarStatus(id, true, req.contexto);

            return res.status(200).json({
                status: 'success',
                message: 'Categoria reativada com sucesso',
                data: { categoria }
            })

        } catch (error) {
            next(error);
        }
    }
}

export default new CategoriasController();