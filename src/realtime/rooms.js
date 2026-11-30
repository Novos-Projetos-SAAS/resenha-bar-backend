function idValido(id) {
    const numero = Number(id);
    return Number.isInteger(numero) && numero > 0 ? numero : null;
}

export function salaPublicaMesa(mesaId) {
    const id = idValido(mesaId);
    return id ? `publico:mesa:${id}` : null;
}

export function salaPublicaComanda(comandaId) {
    const id = idValido(comandaId);
    return id ? `publico:comanda:${id}` : null;
}
