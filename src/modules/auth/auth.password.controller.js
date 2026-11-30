import authPasswordService from "./auth.password.service.js";
import lancarErro from "../../utils/error.utils.js";

class AuthPasswordController {
    async forgot(req, res, next) {
        try {
            const { email } = req.body;

            if (!email) {
                lancarErro('O campo e-mail é obrigatório.', 400);
            }

            await authPasswordService.forgotPassword(email, req.contexto);

            return res.status(200).json({
                status: 'success',
                message: 'E-mail de recuperação enviado com sucesso!'
            });
        } catch (error) {
            next(error);
        }
    }

    async reset(req, res, next) {
        try {
            const { token } = req.params;
            const { senha } = req.body;

            if (!token || !senha) {
                lancarErro('Token e nova senha são obrigatórios.', 400);
            }

            await authPasswordService.resetPassword(token, senha);

            return res.status(200).json({
                status: 'success',
                message: 'Senha alterada com sucesso!'
            });
        } catch (error) {
            next(error);
        }
    }
}

export default new AuthPasswordController();