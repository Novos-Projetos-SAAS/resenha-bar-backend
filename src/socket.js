import { Server } from "socket.io";
import chalk from 'chalk';
import logSymbols from 'log-symbols';
import connection from './database/connection.js';
import { obterOrigensPermitidas } from './config/origens.js';
import { hashToken } from './modules/publico/publico.utils.js';
import { PUBLIC_SESSION_COOKIE } from './modules/publico/publico-session-cookie.js';
import {
    autenticarUsuarioSocket,
    podeGerenciarSalaAdministrativa,
    salaUsuario
} from './realtime/admin-socket-auth.js';
import { salaPublicaComanda, salaPublicaMesa } from './realtime/rooms.js';
import { permissaoSala, sessaoPublicaValida, correspondeInvalidacao } from './realtime/socket-access.js';
import { registrarInvalidacaoSocket } from './realtime/socket-invalidation.js';

let io;

function lerCookie(header = '', nome) {
    const cookies = String(header)
        .split(';')
        .map(item => item.trim())
        .filter(Boolean);

    for (const cookie of cookies) {
        const separador = cookie.indexOf('=');
        if (separador < 0) continue;

        const chave = cookie.slice(0, separador).trim();
        if (chave !== nome) continue;

        try {
            return decodeURIComponent(cookie.slice(separador + 1).trim());
        } catch {
            return cookie.slice(separador + 1).trim();
        }
    }

    return null;
}

const SALAS_ADMIN = ['cozinha', 'comandas', 'mesas'];
const INTERVALO_VALIDACAO_MS = 15000;

function retirarAdmin(socket) {
    if (socket.data.usuario) socket.leave(salaUsuario(socket.data.usuario.id));
    for (const sala of SALAS_ADMIN) socket.leave(sala);
    delete socket.data.usuario;
    delete socket.data.permissoes;
    delete socket.data.expiraAdminEm;
}

function retirarPublico(socket, preservar = []) {
    for (const sala of socket.rooms) {
        if (sala.startsWith('publico:') && !preservar.includes(sala)) socket.leave(sala);
    }
    if (!preservar.length) delete socket.data.sessaoPublica;
}

async function validarAdmin(socket) {
    const dadosJwt = {};
    const identidade = autenticarUsuarioSocket({ handshake: socket.handshake, data: dadosJwt });
    if (!identidade) { retirarAdmin(socket); return false; }

    socket.data.adminEmValidacao = true;
    try {
        const atual = await connection('usuarios as u').join('cargos as c', 'u.cargo_id', 'c.id')
            .where('u.id', identidade.id).where('u.ativo', true).whereNull('u.deletado_em')
            .where('c.ativo', true).whereNull('c.deletado_em')
            .select('u.id', 'u.cargo_id', 'c.nome as cargo_nome').first();
        if (!atual || !socket.connected || socket.data.revogando) { retirarAdmin(socket); return false; }
        const permissoes = await connection('permissoes_usuarios as pu')
            .join('permissoes as p', 'pu.permissao_id', 'p.id')
            .where('pu.usuario_id', atual.id).pluck('p.nome');
        if (!socket.connected || socket.data.revogando || Date.now() >= dadosJwt.expiraAdminEm) {
            retirarAdmin(socket); return false;
        }
        socket.data.usuario = atual;
        socket.data.permissoes = permissoes;
        socket.data.expiraAdminEm = dadosJwt.expiraAdminEm;
        for (const sala of SALAS_ADMIN) {
            if (!podeGerenciarSalaAdministrativa(socket, sala)) socket.leave(sala);
        }
        await socket.join(salaUsuario(atual.id));
        return true;
    } catch (error) {
        retirarAdmin(socket);
        console.warn('Não foi possível validar usuário do socket:', error?.message || error);
        return false;
    } finally {
        delete socket.data.adminEmValidacao;
    }
}

async function vincularSessaoPublica(socket) {
    const token = lerCookie(socket.handshake.headers.cookie, PUBLIC_SESSION_COOKIE);
    if (!token) { retirarPublico(socket); return; }
    socket.data.publicoEmValidacao = true;
    try {
        const sessao = await connection('sessoes_publicas as sp')
            .join('mesas as m', 'sp.mesa_id', 'm.id')
            .leftJoin('comandas as c', 'sp.comanda_id', 'c.id')
            .leftJoin('comanda_participantes as cp', 'sp.participante_id', 'cp.id')
            .select(
                'sp.id', 'sp.mesa_id', 'sp.comanda_id', 'sp.revogado_em', 'sp.expira_em',
                'sp.qr_token_hash', 'm.qr_token', 'm.deletado_em as mesa_deletado_em',
                'c.status as comanda_status', 'c.deletado_em as comanda_deletado_em',
                'cp.ativo as participante_ativo', 'cp.comanda_id as participante_comanda_id'
            )
            .where('sp.token_hash', hashToken(token)).first();

        if (!socket.connected || socket.data.revogando || !sessaoPublicaValida(sessao, sessao?.qr_token ? hashToken(sessao.qr_token) : null)) {
            retirarPublico(socket); return;
        }
        const salas = [salaPublicaMesa(sessao.mesa_id), salaPublicaComanda(sessao.comanda_id)].filter(Boolean);
        retirarPublico(socket, salas);
        socket.data.sessaoPublica = { id: sessao.id, mesa_id: sessao.mesa_id, comanda_id: sessao.comanda_id || null };
        await socket.join(salas);
    } catch (error) {
        retirarPublico(socket);
        console.warn('Não foi possível vincular sessão pública ao Socket.IO:', error?.message || error);
    } finally {
        delete socket.data.publicoEmValidacao;
    }
}

export default function inicializarSocket(servidorHttp) {
    io = new Server(servidorHttp, {
        // O proxy Next.js normaliza /socket.io/ para /socket.io.
        addTrailingSlash: false,
        cors: {
            origin: obterOrigensPermitidas(),
            methods: ["GET", "POST", "PATCH", "DELETE", "PUT"],
            credentials: true
        }
    });

    registrarInvalidacaoSocket(alvo => {
        for (const socket of io.sockets.sockets.values()) {
            if (!correspondeInvalidacao(socket.data, alvo) &&
                !(alvo.mesaId != null && socket.data.publicoEmValidacao)) continue;
            // Remove imediatamente as salas antes de fechar o transporte.
            // O cliente Socket.IO reconecta com os cookies atuais e nova autorização.
            socket.data.revogando = true;
            retirarAdmin(socket);
            retirarPublico(socket);
            socket.conn.close();
        }
    });

    io.on('connection', socket => {
        console.log(`${logSymbols.success} ${chalk.bold.green('Novo dispositivo conectado:')} ${chalk.cyan(socket.id)}`);

        // Identidade provisória só serve para localizar conexões durante a validação.
        // Nenhuma sala é liberada antes da consulta ao banco.
        const identidade = autenticarUsuarioSocket(socket);
        if (identidade) socket.data.usuarioIdAutenticado = identidade.id;
        const expiraAdminEm = socket.data.expiraAdminEm;
        let adminPendente = null;
        let publicoPendente = null;
        const versoes = new Map();
        const atualizarAdmin = () => {
            if (!socket.connected || socket.data.revogando || !identidade) return Promise.resolve(false);
            if (!adminPendente) adminPendente = validarAdmin(socket).finally(() => { adminPendente = null; });
            return adminPendente;
        };
        const atualizarPublico = () => {
            if (!socket.connected || socket.data.revogando) return Promise.resolve();
            if (!publicoPendente) publicoPendente = vincularSessaoPublica(socket).finally(() => { publicoPendente = null; });
            return publicoPendente;
        };
        const revisar = () => {
            void atualizarAdmin();
            void atualizarPublico();
        };

        // Registra os listeners antes de iniciar as consultas assíncronas.
        socket.on('entrar_sala', async (sala, confirmar) => {
            const responder = permitido => { if (typeof confirmar === 'function') confirmar(permitido); };
            if (!permissaoSala(sala)) { responder(false); return; }
            const versao = (versoes.get(sala) || 0) + 1;
            versoes.set(sala, versao);
            const valido = await atualizarAdmin();
            if (!socket.connected || socket.data.revogando || versoes.get(sala) !== versao) return;
            const permitido = valido && podeGerenciarSalaAdministrativa(socket, sala);
            try {
                if (permitido) await socket.join(sala);
                else await socket.leave(sala);
                responder(permitido);
            } catch (error) {
                socket.leave(sala);
                responder(false);
                console.warn('Falha ao inscrever sala:', error?.message || error);
            }
        });

        socket.on('sair_sala', sala => {
            if (!permissaoSala(sala)) return;
            versoes.set(sala, (versoes.get(sala) || 0) + 1);
            socket.leave(sala);
        });

        const intervalo = setInterval(revisar, INTERVALO_VALIDACAO_MS);
        intervalo.unref?.();
        // O JWT também perde as salas no momento da expiração, sem depender do próximo ciclo.
        let timerExpiracao;
        const agendarExpiracao = () => {
            const restante = expiraAdminEm - Date.now();
            if (restante <= 0) { retirarAdmin(socket); return; }
            timerExpiracao = setTimeout(agendarExpiracao, Math.min(restante, 2147483647));
            timerExpiracao.unref?.();
        };
        if (identidade) agendarExpiracao();

        socket.on('disconnect', () => {
            clearInterval(intervalo);
            clearTimeout(timerExpiracao);
            console.log(`${logSymbols.error} ${chalk.bold.red('Dispositivo desconectado:')} ${chalk.cyan(socket.id)}`);
        });
        revisar();
    });

    return io;
}

export function getIO() {
    if (!io) {
        throw new Error('Socket.IO não foi inicializado');
    }
    return io;
}
