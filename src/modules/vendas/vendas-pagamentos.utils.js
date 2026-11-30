export const MAX_CENTAVOS = 9_999_999_999;

export function paraCentavos(valor) {
    const numero = Number(valor);
    return Number.isFinite(numero) ? Math.round(numero * 100) : NaN;
}

export function deCentavos(valor) {
    return Number((Number(valor) / 100).toFixed(2));
}

export function somarCentavos(pagamentos) {
    return pagamentos.reduce((total, pagamento) => total + Number(pagamento.valor_centavos || 0), 0);
}
