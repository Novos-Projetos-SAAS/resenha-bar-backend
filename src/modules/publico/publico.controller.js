import publicoService from './publico.service.js';
import atendimentoPublicoService from './atendimento-publico.service.js';
import {
    definirCookieSessao,
    reiniciarCookieSessaoPublica
} from './publico-session-cookie.js';

class PublicoController {
    async estabelecimento(req, res, next) {
        try {
            const [estabelecimento, atendimento] = await Promise.all([
                publicoService.obterEstabelecimento(),
                atendimentoPublicoService.obterStatus()
            ]);

            return res.status(200).json({
                status: 'success',
                data: {
                    estabelecimento: {
                        ...estabelecimento,
                        atendimento
                    }
                }
            });
        } catch (error) {
            next(error);
        }
    }

    async mesa(req, res, next) {
        try {
            const [dados, atendimento] = await Promise.all([
                publicoService.obterMesa(req.params.qrToken),
                atendimentoPublicoService.obterStatus()
            ]);

            atendimentoPublicoService.garantir(atendimento);

            reiniciarCookieSessaoPublica(res, req);

            return res.status(200).json({
                status: 'success',
                data: {
                    ...dados,
                    atendimento
                }
            });
        } catch (error) {
            next(error);
        }
    }

    async criarSessao(req, res, next) {
        try {
            await atendimentoPublicoService.garantirDisponivel();
            const resultado = await publicoService.criarSessao(req.body || {});
            const { token, ...dadosPublicos } = resultado;

            reiniciarCookieSessaoPublica(res, req);
            definirCookieSessao(res, req, token);

            return res.status(201).json({
                status: 'success',
                message: 'Sessão da mesa iniciada com sucesso.',
                data: dadosPublicos
            });
        } catch (error) {
            next(error);
        }
    }

    async sessaoAtual(req, res, next) {
        try {
            if (!req.sessaoPublica?.comanda_id) {
                await atendimentoPublicoService.garantirDisponivel();
            }

            const sessao = await publicoService.obterSessaoAtual(req.sessaoPublica);

            return res.status(200).json({
                status: 'success',
                data: { sessao }
            });
        } catch (error) {
            next(error);
        }
    }

    async cardapio(req, res, next) {
        try {
            if (!req.sessaoPublica?.comanda_id) {
                await atendimentoPublicoService.garantirDisponivel();
            }

            const cardapio = await publicoService.listarCardapio(req.sessaoPublica);

            return res.status(200).json({
                status: 'success',
                data: cardapio
            });
        } catch (error) {
            next(error);
        }
    }

    async criarPedido(req, res, next) {
        try {
            await atendimentoPublicoService.garantirDisponivel();

            const resultado = await publicoService.finalizarPedido(
                req.sessaoPublica,
                req.body || {},
                req.contexto
            );

            return res.status(resultado.repetido ? 200 : 201).json({
                status: 'success',
                message: resultado.repetido
                    ? 'Pedido já confirmado anteriormente.'
                    : 'Pedido confirmado e enviado para a cozinha.',
                data: resultado
            });
        } catch (error) {
            next(error);
        }
    }

    async meusPedidos(req, res, next) {
        try {
            const pedidos = await publicoService.listarMeusPedidos(req.sessaoPublica);

            return res.status(200).json({
                status: 'success',
                data: { pedidos }
            });
        } catch (error) {
            next(error);
        }
    }

    async resumoComanda(req, res, next) {
        try {
            const resumo = await publicoService.resumoComanda(req.sessaoPublica);

            return res.status(200).json({
                status: 'success',
                data: { resumo }
            });
        } catch (error) {
            next(error);
        }
    }

    async solicitarConta(req, res, next) {
        try {
            const resumo = await publicoService.solicitarConta(
                req.sessaoPublica,
                req.contexto
            );

            return res.status(200).json({
                status: 'success',
                message: 'Conta solicitada. Um funcionário dará continuidade ao atendimento.',
                data: { resumo }
            });
        } catch (error) {
            next(error);
        }
    }
}

export default new PublicoController();
