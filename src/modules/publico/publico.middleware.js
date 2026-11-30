import publicoService from './publico.service.js';
import {
    limparCookieSessao,
    obterTokenSessaoRequest
} from './publico-session-cookie.js';

export default async function verificarSessaoPublica(req, res, next) {
    try {
        const token = obterTokenSessaoRequest(req);

        if (!token) {
            limparCookieSessao(res, req);

            return res.status(401).json({
                status: 'fail',
                message: 'Sessão pública não informada. Escaneie o QR Code da mesa.'
            });
        }

        req.sessaoPublica = await publicoService.validarSessao(token);
        req.tokenSessaoPublica = token;

        return next();
    } catch (error) {
        if ([401, 410].includes(Number(error?.statusCode || error?.status))) {
            limparCookieSessao(res, req);
        }

        return next(error);
    }
}
