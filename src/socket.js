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

async function vincularSessaoPublica(socket) {
    const token = lerCookie(socket.handshake.headers.cookie, PUBLIC_SESSION_COOKIE);
    if (!token) return;

    try {
        const sessao = await connection('sessoes_publicas as sp')
            .join('mesas as m', 'sp.mesa_id', 'm.id')
            .leftJoin('comandas as c', 'sp.comanda_id', 'c.id')
            .select(
                'sp.id',
                'sp.mesa_id',
                'sp.comanda_id',
                'sp.revogado_em',
                'sp.expira_em',
                'sp.qr_token_hash',
                'm.qr_token',
                'm.deletado_em as mesa_deletado_em',
                'c.status as comanda_status'
            )
            .where('sp.token_hash', hashToken(token))
            .first();

        if (!sessao || sessao.revogado_em) return;
        if (new Date(sessao.expira_em).getTime() <= Date.now()) return;
        if (sessao.mesa_deletado_em || !sessao.qr_token) return;
        if (hashToken(sessao.qr_token) !== sessao.qr_token_hash) return;

        const salaMesa = salaPublicaMesa(sessao.mesa_id);
        if (salaMesa) socket.join(salaMesa);

        if (
            sessao.comanda_id &&
            ['Aberta', 'Aguardando Pagamento'].includes(sessao.comanda_status)
        ) {
            const salaComanda = salaPublicaComanda(sessao.comanda_id);
            if (salaComanda) socket.join(salaComanda);
        }

        socket.data.sessaoPublica = {
            id: sessao.id,
            mesa_id: sessao.mesa_id,
            comanda_id: sessao.comanda_id || null
        };
    } catch (error) {
        console.warn('Não foi possível vincular sessão pública ao Socket.IO:', error?.message || error);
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

    io.on('connection', async (socket) => {
        console.log(
            `${logSymbols.success} ${chalk.bold.green('Novo dispositivo conectado:')} ${chalk.cyan(socket.id)}`
        );

        // Registra os listeners antes das consultas assíncronas: o cliente pode
        // solicitar a sala imediatamente no evento connect.
        const identidadePronta = (async () => {
            const usuario = autenticarUsuarioSocket(socket);
            if (usuario) {
                try {
                    const atual = await connection('usuarios as u').join('cargos as c','u.cargo_id','c.id')
                        .where('u.id',usuario.id).where('u.ativo',true).whereNull('u.deletado_em')
                        .where('c.ativo',true).whereNull('c.deletado_em')
                        .select('u.id','u.cargo_id','c.nome as cargo_nome').first();
                    if (!atual || !socket.connected) delete socket.data.usuario;
                    else {
                        socket.data.usuario=atual;
                        socket.join(salaUsuario(atual.id));
                    }
                } catch(error) {
                    delete socket.data.usuario;
                    console.warn('Não foi possível validar usuário do socket:',error?.message||error);
                }
            }
            await vincularSessaoPublica(socket);

        })();

        // Sala de mesas transmite somente invalidação; a consulta continua protegida pela API.
        let versaoInscricaoMesas = 0;
        socket.on('entrar_sala', async (sala, confirmar) => {
            if (typeof sala !== 'string' || !sala.trim()) return;
            if (sala === 'mesas') {
                const versao = ++versaoInscricaoMesas;
                await identidadePronta;
                const usuario = socket.data.usuario;
                let permitido = false;
                try {
                    if (usuario && socket.connected) {
                        permitido = Number(usuario.cargo_id) === 1 || ['admin', 'administrador'].includes(String(usuario.cargo_nome || '').toLowerCase());
                        if (!permitido) {
                            permitido = !!(await connection('permissoes_usuarios as pu')
                                .join('permissoes as p', 'pu.permissao_id', 'p.id')
                                .where('pu.usuario_id', usuario.id).where('p.nome', 'mesas.listar').first());
                        }
                    }
                    if (!socket.connected || versao !== versaoInscricaoMesas) return;
                    if (permitido) await socket.join('mesas');
                    else await socket.leave('mesas');
                } catch (error) {
                    permitido = false;
                    console.warn('Falha ao autorizar sala de mesas:', error?.message || error);
                }
                if (typeof confirmar === 'function') confirmar(permitido);
                return;
            }
            await identidadePronta;
            if (!socket.connected || !podeGerenciarSalaAdministrativa(socket, sala)) return;

            socket.join(sala);
            console.log(
                `${logSymbols.info} ${chalk.blue('Dispositivo')} ${chalk.cyan(socket.id)} ${chalk.blue('entrou na sala:')} ${chalk.bold.yellow(sala)}`
            );
        });

        socket.on('sair_sala', async (sala) => {
            if (typeof sala !== 'string' || !sala.trim()) return;
            if (sala === 'mesas') {
                ++versaoInscricaoMesas;
                await socket.leave('mesas');
                return;
            }
            await identidadePronta;
            if (!socket.connected || !podeGerenciarSalaAdministrativa(socket, sala)) return;
            socket.leave(sala);
        });

        socket.on('disconnect', () => {
            console.log(
                `${logSymbols.error} ${chalk.bold.red('Dispositivo desconectado:')} ${chalk.cyan(socket.id)}`
            );
        });
    });

    return io;
}

export function getIO() {
    if (!io) {
        throw new Error('Socket.IO não foi inicializado');
    }
    return io;
}
