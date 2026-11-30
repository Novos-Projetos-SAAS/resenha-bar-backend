import cargosService from './cargos.service.js';

class CargosController {
    
    async criar(req, res, next) {
        try {
            const { nome, descricao } = req.body;

            if (!nome) {
                return res.status(400).json({
                    status: 'error',
                    message: 'O nome do cargo é obrigatório.'
                });
            }

            req.contexto.usuarioId = req.usuario?.id;
            const cargo = await cargosService.criar({ nome, descricao }, req.contexto);

            return res.status(201).json({
                status: 'success',
                message: 'Cargo criado com sucesso.',
                data: { cargo }
            });
        } catch (error) {
            next(error);
        }
    }

    async listarTodos(req, res, next) {
        try {
            const { termo, ativo, pagina, limite } = req.query;

            const filtros = {
                termo: termo ? termo.trim() : undefined,
                pagina: pagina ? parseInt(pagina, 10) : 1,
                limite: limite ? parseInt(limite, 10) : 10,
            };

            if (ativo === 'true') filtros.ativo = true;
            if (ativo === 'false') filtros.ativo = false;

            const resultado = await cargosService.listarTodos(filtros);

            return res.status(200).json({
                status: 'success',
                data: resultado
            });
        } catch (error) {
            next(error);
        }
    }

    async listarPorId(req, res, next) {
        try {
            const { id } = req.params;
            const cargo = await cargosService.listarPorId(id);

            return res.status(200).json({
                status: 'success',
                data: { cargo }
            });
        } catch (error) {
            next(error);
        }
    }

    async editar(req, res, next) {
        try {
            const { id } = req.params;
            const { nome, descricao } = req.body;

            if (nome === undefined && descricao === undefined) {
                return res.status(400).json({
                    status: 'error',
                    message: 'Nenhum dado fornecido para atualização.'
                });
            }

            req.contexto.usuarioId = req.usuario?.id;
            const cargo = await cargosService.editar(id, { nome, descricao }, req.contexto);

            return res.status(200).json({
                status: 'success',
                message: 'Cargo atualizado com sucesso.',
                data: { cargo }
            });
        } catch (error) {
            next(error);
        }
    }

    async inativar(req, res, next) {
        try {
            const { id } = req.params;
            req.contexto.usuarioId = req.usuario?.id;
            
            await cargosService.inativar(id, req.contexto);
            return res.status(200).json({
                status: 'success',
                message: 'Cargo inativado com sucesso.'
            });
        } catch (error) {
            next(error);
        }
    }

    async reativar(req, res, next) {
        try {
            const { id } = req.params;
            req.contexto.usuarioId = req.usuario?.id;
            
            await cargosService.reativar(id, req.contexto);

            return res.status(200).json({
                status: 'success',
                message: 'Cargo reativado com sucesso.'
            });
        } catch (error) {
            next(error);
        }
    }
}

export default new CargosController();