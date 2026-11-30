import authService from './auth.service.js';
import lancarErro from '../../utils/error.utils.js';

const COOKIE_TOKEN = 'token';
const OITO_HORAS_MS = 8 * 60 * 60 * 1000;

function opcoesCookieToken() {
    return {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: OITO_HORAS_MS
    };
}

function opcoesLimpezaCookieToken() {
    const { maxAge, ...opcoes } = opcoesCookieToken();
    return opcoes;
}

class AuthController {
    async login(req, res, next) {
        try {
            const { email, senha } = req.body;

            if (!email || !senha) {
                lancarErro('Email e senha são obrigatórios', 400);
            }

            const { token, usuario } = await authService.login(
                { email, senha },
                req.contexto
            );

            res.cookie(COOKIE_TOKEN, token, opcoesCookieToken());

            return res.status(200).json({
                status: 'success',
                message: 'Login realizado com sucesso',
                data: {
                    usuario
                }
            });
        } catch (error) {
            next(error);
        }
    }

    async logout(req, res, next) {
        try {
            await authService.registrarLogout(req.usuario?.id, req.contexto);

            res.clearCookie(COOKIE_TOKEN, opcoesLimpezaCookieToken());

            return res.status(200).json({
                status: 'success',
                message: 'Logout realizado com sucesso'
            });
        } catch (error) {
            next(error);
        }
    }

    async me(req, res, next) {
        try {
            const usuario = await authService.getMe(req.usuario.id);

            if (!usuario) {
                return res.status(404).json({ message: 'Usuário não encontrado' });
            }

            return res.status(200).json({
                status: 'success',
                data: { usuario }
            });
        } catch (error) {
            next(error);
        }
    }
}

export default new AuthController();
