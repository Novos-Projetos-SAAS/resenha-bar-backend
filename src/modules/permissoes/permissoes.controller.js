import PermissaoService from "./permissoes.service.js"

class PermissaoController {

    async listarTodas(req, res, next) {
        try {
            const permissoes = await PermissaoService.listarTodas();

            return res.status(200).json({
                status: 'success',
                message: 'Lista de permissões recuperada com sucesso.',
                data: permissoes
            });
        } catch (error) {
            next(error);
        }
    }

    async buscarPorUsuario(req, res, next) {
        try {
            const { id } = req.params;
            const permissoes = await PermissaoService.buscarPorUsuario(id);

            return res.status(200).json({
                status: 'success',
                message: 'Permissões do usuário recuperadas com sucesso.',
                data: permissoes
            });
        } catch (error) {
            next(error);
        }
    }

    async sincronizar(req, res, next) {
        try {
            const { id } = req.params;
            const { permissoes } = req.body; // Array de strings: ['comandas.abrir', 'usuarios.criar']
            const adminId = req.usuario.id;

            const novasPermissoes = await PermissaoService.sincronizar(
                { usuarioId: id, permissoesArray: permissoes, adminId },
                req.contexto || {}
            );

            return res.status(200).json({
                status: 'success',
                message: 'Permissões atualizadas com sucesso.',
                data: novasPermissoes
            });
        } catch (error) {
            next(error);
        }
    }
}

export default new PermissaoController();