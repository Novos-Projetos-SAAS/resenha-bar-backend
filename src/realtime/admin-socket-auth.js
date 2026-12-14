import jwt from 'jsonwebtoken';
import { podeAcessarSala } from './socket-access.js';

function lerCookie(header = '', nome) {
    for (const item of String(header).split(';')) {
        const [chave, ...valor] = item.trim().split('=');
        if (chave === nome) return valor.join('=') || null;
    }
    return null;
}

function lerBearer(header = '') {
    return String(header).trim().match(/^Bearer\s+(\S+)$/i)?.[1] || null;
}

export function salaUsuario(usuarioId) {
    return `usuario:${usuarioId}`;
}

export function podeGerenciarSalaAdministrativa(socket, sala) {
    return podeAcessarSala(socket?.data?.usuario, socket?.data?.permissoes, sala);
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
        if (!Number.isSafeInteger(id) || id <= 0 || !Number.isFinite(payload.exp) || payload.exp * 1000 <= Date.now()) return null;

        socket.data.usuario = { id, cargo_id: payload.cargo_id };
        socket.data.expiraAdminEm = payload.exp * 1000;
        return socket.data.usuario;
    } catch {
        return null;
    }
}
