export const TIPOS_NOTIFICACAO = Object.freeze({
    NOVO_PEDIDO: 'NOVO_PEDIDO',
    PEDIDO_PRONTO: 'PEDIDO_PRONTO',
    CONTA_SOLICITADA: 'CONTA_SOLICITADA',
    ESTOQUE_BAIXO: 'ESTOQUE_BAIXO',
    ESTOQUE_ESGOTADO: 'ESTOQUE_ESGOTADO'
});

export const PERMISSOES_POR_TIPO = Object.freeze({
    NOVO_PEDIDO: ['cozinha.fila'],
    PEDIDO_PRONTO: ['comandas.listar'],
    CONTA_SOLICITADA: ['comandas.fechar', 'caixas.visualizar']
});

export const PREFERENCIAS_PADRAO = Object.freeze({
    notificacoes_ativas: true,
    mostrar_badge: true,
    mostrar_toast: true,
    tocar_som: true
});
