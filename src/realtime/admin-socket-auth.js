import jwt from 'jsonwebtoken';

function lerCookie(header = '', nome) {
    for (const item of String(header).split(';')) {
        const [chave, ...valor] = item.trim().split('=');
        if (chave === nome) return valor.join('=') || null;
    }
    return null;
}

function lerBearer(header = '') {
    const [esquema, token] = String(header).trim().split(/\s+/, 2);
    return esquema?.toLowerCase() === 'bearer' && token ? token : null;
}

export function salaUsuario(usuarioId) {
    return `usuario:${usuarioId}`;
}

export function podeGerenciarSalaAdministrativa(socket, sala) {
    return Boolean(socket?.data?.usuario) && ['cozinha', 'comandas'].includes(sala);
}

export function autenticarUsuarioSocket(socket, {
    verificarJwt = jwt.verify,
    secret = process.env.JWT_SECRET
} = {}) {
    const headers = socket?.handshake?.headers || {};
    const token = lerCookie(headers.cookie, 'token') || lerBearer(headers.authorization);

    if (!token || !secret || secret === 'chave_secreta_padrao') return null;

    try {
        const payload = verificarJwt(token, secret, { algorithms: ['HS256'] });
        const id = Number(payload?.id);
        if (!Number.isInteger(id) || id <= 0) return null;

        socket.data.usuario = { id, cargo_id: payload.cargo_id };
        return socket.data.usuario;
    } catch {
        return null;
    }
}
