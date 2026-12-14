function registrarFalha(logger, sala, evento, error) {
    try {
        logger?.warn?.(
            `Falha ao emitir evento Socket.IO "${evento}" na sala "${sala}":`,
            error?.message || error
        );
    } catch {
        // A observabilidade também não pode invalidar um pedido já confirmado.
    }
}

function emitirSeguro(emitir, sala, evento, payload, logger) {
    try {
        void Promise.resolve(emitir(sala, evento, payload))
            .catch(error => registrarFalha(logger, sala, evento, error));
    } catch (error) {
        registrarFalha(logger, sala, evento, error);
    }
}

export function emitirPedidoConfirmado(resultado, emitir, opcoes = {}) {
    if (resultado?.repetido) return;

    const pedido_id = Number(resultado?.pedido_id);
    const comanda_id = Number(resultado?.comanda?.id ?? resultado?.comanda_id);
    const dadosPedido = { pedido_id, comanda_id };
    const solicitante_nome = opcoes.solicitante_nome ?? resultado?.ator?.nome;
    const motivo = opcoes.motivo || 'pedido_criado';
    const logger = opcoes.logger || console;
    const pedidoCozinha = {
        ...dadosPedido,
        ...(opcoes.mesa_numero == null ? {} : { mesa_numero: opcoes.mesa_numero }),
        ...(solicitante_nome ? { solicitante_nome } : {})
    };

    emitirSeguro(emitir, 'cozinha', 'novo_pedido_cozinha', pedidoCozinha, logger);
    emitirSeguro(emitir, 'comandas', 'comanda_atualizada', {
        id: comanda_id,
        motivo
    }, logger);
    emitirSeguro(emitir, 'comandas', 'comandas_lista_atualizada', {
        id: comanda_id,
        motivo
    }, logger);

    emitirSeguro(emitir, 'mesas', 'mesas_lista_atualizada', {}, logger);

    if (opcoes.publico?.sala) {
        emitirSeguro(emitir, opcoes.publico.sala, 'publico_atualizado', {
            motivo: opcoes.publico.motivo || motivo,
            ...dadosPedido
        }, logger);
    }
}
