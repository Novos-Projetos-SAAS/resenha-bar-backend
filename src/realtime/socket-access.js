const PERMISSOES_SALAS = Object.freeze({
    cozinha: 'cozinha.fila',
    comandas: 'comandas.listar',
    mesas: 'mesas.listar'
});

export function permissaoSala(sala) {
    return typeof sala === 'string' && Object.hasOwn(PERMISSOES_SALAS, sala) ? PERMISSOES_SALAS[sala] : null;
}

export function podeAcessarSala(usuario, permissoes, sala) {
    const permissao = permissaoSala(sala);
    if (!usuario || !permissao) return false;
    const admin = Number(usuario.cargo_id) === 1 ||
        ['admin', 'administrador'].includes(String(usuario.cargo_nome || '').toLowerCase());
    return admin || (Array.isArray(permissoes) && permissoes.includes(permissao));
}

export function sessaoPublicaValida(sessao, hashQr, agora = Date.now()) {
    if (!sessao || sessao.revogado_em || sessao.mesa_deletado_em || !sessao.qr_token) return false;
    const expira = new Date(sessao.expira_em).getTime();
    if (!Number.isFinite(expira) || expira <= agora || hashQr !== sessao.qr_token_hash) return false;
    if (sessao.comanda_id && (
        !['Aberta', 'Aguardando Pagamento'].includes(sessao.comanda_status) ||
        sessao.comanda_deletado_em || sessao.participante_ativo !== true ||
        Number(sessao.participante_comanda_id) !== Number(sessao.comanda_id)
    )) return false;
    return true;
}

export function correspondeInvalidacao(dados, alvo) {
    if (alvo.usuarioId != null) return Number(dados?.usuarioIdAutenticado ?? dados?.usuario?.id) === Number(alvo.usuarioId);
    if (alvo.cargoId != null) return dados?.adminEmValidacao === true ||
        Number(dados?.usuario?.cargo_id) === Number(alvo.cargoId);
    if (alvo.mesaId != null) return Number(dados?.sessaoPublica?.mesa_id) === Number(alvo.mesaId);
    return false;
}
