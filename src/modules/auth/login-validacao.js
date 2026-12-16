import lancarErro from '../../utils/error.utils.js';

export async function validarCredenciais(usuario, senha, compararSenha) {
    if (!usuario || !await compararSenha(senha, usuario.senha_hash)) {
        lancarErro('Email ou senha incorretos', 401);
    }
    // Só revela o estado da conta a quem apresentou a senha correta.
    if (!usuario.ativo || usuario.deletado_em) {
        lancarErro('Sua conta está inativa. Entre em contato com o administrador.', 403);
    }
    if (!usuario.cargo_ativo || usuario.cargo_deletado_em) {
        lancarErro('Seu cargo está inativo. Entre em contato com o administrador.', 403);
    }
}
