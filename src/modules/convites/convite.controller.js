import conviteService from "./convite.service.js";

class ConviteController { 

    async gerarConvite(req, res, next) {
        
        try {
            const { cargo_id } = req.body;
            const adminId = req.usuario.id;

            const resultado = await conviteService.gerarConvite({ cargo_id, adminId }, req.contexto);

            return res.status(201).json({
                status: 'success',
                message: 'Convite gerado com sucesso.',
                data: resultado
            })

        } catch (error) {
            
            next(error);

        }
    }

    async cadastrarPorConvite(req, res, next) {
        try {
            const { nome, email, senha, token_convite } = req.body;

            const novoUsuario = await conviteService.consumirConvite({ nome, email, senha, token_convite }, req.contexto);

            return res.status(201).json({
                status: 'success',
                message: 'Usuário cadastrado com sucesso.',
                data: novoUsuario
            })

        } catch (error) {
            next(error);
        }
    }   
}

export default new ConviteController();