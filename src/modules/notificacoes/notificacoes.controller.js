import notificacoesServicePadrao from './notificacoes.service.js';

function obterUsuarioId(req) {
    return Number(req.usuario.id);
}

function removerUsuarioId(dados) {
    if (!dados || typeof dados !== 'object' || Array.isArray(dados)) return dados;
    const { usuario_id: _usuarioIdIgnorado, ...dadosSemUsuarioId } = dados;
    return dadosSemUsuarioId;
}

export function criarNotificacoesController(notificacoesService = notificacoesServicePadrao) {
    return {
        async listar(req, res, next) {
            try {
                const resultado = await notificacoesService.listarDoUsuario(
                    obterUsuarioId(req),
                    removerUsuarioId(req.query)
                );
                return res.status(200).json(resultado);
            } catch (error) {
                return next(error);
            }
        },

        async resumo(req, res, next) {
            try {
                const resumo = await notificacoesService.obterResumo(obterUsuarioId(req));
                return res.status(200).json(resumo);
            } catch (error) {
                return next(error);
            }
        },

        async marcarLida(req, res, next) {
            try {
                const notificacao = await notificacoesService.marcarLida(
                    obterUsuarioId(req),
                    Number(req.params.id)
                );
                return res.status(200).json({ notificacao });
            } catch (error) {
                return next(error);
            }
        },

        async marcarTodasLidas(req, res, next) {
            try {
                const atualizadas = await notificacoesService.marcarTodasLidas(obterUsuarioId(req));
                return res.status(200).json({ atualizadas });
            } catch (error) {
                return next(error);
            }
        },

        async obterPreferencias(req, res, next) {
            try {
                const preferencias = await notificacoesService.obterPreferencias(obterUsuarioId(req));
                return res.status(200).json({ preferencias });
            } catch (error) {
                return next(error);
            }
        },

        async salvarPreferencias(req, res, next) {
            try {
                const preferencias = await notificacoesService.salvarPreferencias(
                    obterUsuarioId(req),
                    removerUsuarioId(req.body)
                );
                return res.status(200).json({ preferencias });
            } catch (error) {
                return next(error);
            }
        }
    };
}

export default criarNotificacoesController();
