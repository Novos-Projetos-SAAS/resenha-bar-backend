import cardapioService from './cardapio.service.js';

/**
 * Controller público do cardápio.
 * Nenhuma operação de cadastro ou edição é exposta nesta rota.
 */
class CardapioController {
    async listar(req, res, next) {
        try {
            const token = req.query.token?.trim();

            if (!token) {
                return res.status(400).json({
                    status: 'error',
                    message: 'Token da mesa não informado.'
                });
            }

            const cardapio = await cardapioService.listarPorMesa(token);

            return res.status(200).json({
                status: 'success',
                data: cardapio
            });
        } catch (error) {
            next(error);
        }
    }
}

export default new CardapioController();
