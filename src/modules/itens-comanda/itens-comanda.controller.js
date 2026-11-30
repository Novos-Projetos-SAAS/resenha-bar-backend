import itensComandaService from './itens-comanda.service.js';

class ItensComandaController {

    async adicionarItem(req, res, next) {
        try {
            const { comanda_id, produto_id, quantidade, observacao, origem } = req.body;

            if (!comanda_id || !produto_id) return res.status(400).json({ status: 'error', message: 'Os IDs da comanda e do produto são obrigatórios.' });

            const contexto = req.contexto || {};
            contexto.usuarioId = req.usuario?.id;

            const item = await itensComandaService.adicionarItem({ comanda_id, produto_id, quantidade: quantidade ?? 1, observacao, origem: origem || (req.usuario ? 'Garçom' : 'Cliente') }, contexto);

            return res.status(201).json({ status: 'success', message: 'Item adicionado.', data: { item } });

        } catch (error) {
            next(error);
        }
    }

    async listarPorComanda(req, res, next) {
        try {
            const itens = await itensComandaService.listarPorComanda(req.params.id);
            return res.status(200).json({ status: 'success', data: { itens } });
        } catch (error) {
            next(error);
        }
    }

    async atualizarStatus(req, res, next) {
        try {
            const contexto = req.contexto || {};
            contexto.usuarioId = req.usuario?.id;

            const item = await itensComandaService.atualizarStatus(req.params.id, { status_pedido: req.body.status_pedido }, contexto);

            return res.status(200).json({ status: 'success', message: 'Status atualizado.', data: { item } });

        } catch (error) {
            next(error);
        }
    }

    async removerItem(req, res, next) {
        try {
            const contexto = req.contexto || {};
            contexto.usuarioId = req.usuario?.id;

            await itensComandaService.removerItem(req.params.id, contexto);

            return res.status(200).json({ status: 'success', message: 'Item removido e total da comanda recalculado.' });

        } catch (error) {
            next(error);
        }
    }

    async listarFilaCozinha(req, res, next) {
        try {
            const fila = await itensComandaService.listarFilaCozinha();
            return res.status(200).json({ status: 'success', data: { fila } });
        } catch (error) {
            next(error);
        }
    }
}

export default new ItensComandaController();