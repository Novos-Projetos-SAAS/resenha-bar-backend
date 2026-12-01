import vendasService from './vendas.service.js';

const prepararContexto = req => {
    const contexto = req.contexto || {};
    contexto.usuarioId = req.usuario?.id;
    return contexto;
};

class VendasController {
    async listarTodos(req, res, next) {
        try {
            const resultado = await vendasService.listarTodos({
                termo: req.query.termo,
                status: req.query.status,
                metodo_pagamento: req.query.metodo_pagamento,
                usuario_id: req.query.usuario_id ? Number(req.query.usuario_id) : undefined,
                data_inicio: req.query.data_inicio,
                data_fim: req.query.data_fim,
                pagina: req.query.pagina ? Number(req.query.pagina) : 1,
                limite: req.query.limite ? Number(req.query.limite) : 20
            });
            return res.status(200).json({ status: 'success', data: resultado });
        } catch (error) {
            next(error);
        }
    }

    async listarPorId(req, res, next) {
        try {
            const resultado = await vendasService.listarPorId(req.params.id);
            return res.status(200).json({ status: 'success', data: resultado });
        } catch (error) {
            next(error);
        }
    }

    async cancelar(req, res, next) {
        try {
            const venda = await vendasService.cancelar(req.params.id, { motivo: req.body?.motivo, repor_estoque: req.body?.repor_estoque, motivo_reposicao: req.body?.motivo_reposicao }, prepararContexto(req));
            return res.status(200).json({ status: 'success', message: 'Venda cancelada e estorno registrado com sucesso.', data: { venda } });
        } catch (error) {
            next(error);
        }
    }
}

export default new VendasController();
