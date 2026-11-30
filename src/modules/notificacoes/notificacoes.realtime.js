import { salaUsuario } from '../../realtime/admin-socket-auth.js';

function registrarFalha(logger, sala, evento, error) {
    try {
        logger?.warn?.(
            `Falha ao emitir notificação Socket.IO "${evento}" na sala "${sala}":`,
            error?.message || error
        );
    } catch {
        // A observabilidade não pode invalidar uma notificação persistida.
    }
}

async function emitirSeguro(emitir, sala, evento, payload, logger) {
    try {
        await emitir(sala, evento, payload);
    } catch (error) {
        registrarFalha(logger, sala, evento, error);
    }
}

function salasDosDestinatarios(destinatarios) {
    return (destinatarios || [])
        .map(Number)
        .filter(id => Number.isInteger(id) && id > 0)
        .map(salaUsuario);
}

async function emitirPadrao(sala, evento, payload) {
    const { getIO } = await import('../../socket.js');
    return getIO().to(sala).emit(evento, payload);
}

export function criarNotificacoesRealtime({ emitir = emitirPadrao, logger = console } = {}) {
    async function emitirParaDestinatarios(notificacao, evento) {
        for (const sala of salasDosDestinatarios(notificacao?.destinatarios)) {
            await emitirSeguro(emitir, sala, evento, notificacao, logger);
        }
    }

    return {
        emitirNova(notificacao) {
            return emitirParaDestinatarios(notificacao, 'notificacao_nova');
        },

        emitirLeitura(usuarioId, payload) {
            return emitirSeguro(emitir, salaUsuario(usuarioId), 'notificacao_lida', payload, logger);
        },

        emitirResolucao(notificacao) {
            return emitirParaDestinatarios(notificacao, 'notificacao_resolvida');
        },

        emitirPreferencias(usuarioId, preferencias) {
            return emitirSeguro(
                emitir,
                salaUsuario(usuarioId),
                'notificacoes_preferencias_atualizadas',
                preferencias,
                logger
            );
        }
    };
}

export default criarNotificacoesRealtime();
