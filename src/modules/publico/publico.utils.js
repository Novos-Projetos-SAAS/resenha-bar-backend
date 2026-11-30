import crypto from 'crypto';
export { normalizarItensPedido as validarItensPedido, validarIdempotencyKey } from '../pedidos/pedidos.utils.js';

function erroValidacao(message, statusCode = 400) {
    const error = new Error(message);
    error.statusCode = statusCode;
    throw error;
}

export function hashToken(token) {
    if (typeof token !== 'string' || !token.trim()) {
        erroValidacao('Token inválido.', 401);
    }

    return crypto
        .createHash('sha256')
        .update(token.trim())
        .digest('hex');
}

export function validarNomePublico(nome) {
    const nomeNormalizado = typeof nome === 'string'
        ? nome.trim().replace(/\s+/g, ' ')
        : '';

    if (nomeNormalizado.length < 2 || nomeNormalizado.length > 80) {
        erroValidacao('Informe um nome entre 2 e 80 caracteres.');
    }

    return nomeNormalizado;
}

export function agruparStatusPedido(statusItens = []) {
    if (!Array.isArray(statusItens) || statusItens.length === 0) {
        return 'Pendente';
    }

    if (statusItens.every((status) => status === 'Entregue')) {
        return 'Entregue';
    }

    if (statusItens.every((status) => ['Pronto', 'Entregue'].includes(status))) {
        return 'Pronto';
    }

    if (statusItens.some((status) => ['Preparando', 'Pronto', 'Entregue'].includes(status))) {
        return 'Preparando';
    }

    return 'Pendente';
}
