// Sem dependência do servidor HTTP: serviços podem chamar após o commit.
let consumidor = null;
export function registrarInvalidacaoSocket(fn) {
    consumidor = fn;
}
export function invalidarSockets(alvo) {
    try { consumidor?.(alvo); }
    catch (error) {
        console.warn('Falha na invalidação de sockets:', error?.message || error);
    }
}
