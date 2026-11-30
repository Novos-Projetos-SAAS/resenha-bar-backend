import pedidosService from './pedidos.service.js';

export function criarPedidosController(service = pedidosService) {
    return {
        async criarAdmin(req, res, next) {
            try {
                const resultado = await service.criarAdmin(
                    req.usuario.id,
                    req.body || {},
                    req.contexto || {}
                );
                return res.status(resultado.repetido ? 200 : 201).json({
                    status: 'success',
                    data: resultado
                });
            } catch (error) {
                return next(error);
            }
        }
    };
}

export default criarPedidosController();
