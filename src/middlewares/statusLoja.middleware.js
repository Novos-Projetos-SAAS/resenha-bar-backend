import statusLojaService from "../modules/status-loja/status-loja.service.js";

/**
 * Bloqueia exclusivamente operações que criam novas comandas ou adicionam consumo.
 * Comandas já abertas continuam podendo ser consultadas, pagas, fechadas ou canceladas.
 */
export default async function verificarEstabelecimentoAberto(req, res, next) {
    try {
        await statusLojaService.garantirAberta();
        return next();
    } catch (error) {
        return next(error);
    }
}
