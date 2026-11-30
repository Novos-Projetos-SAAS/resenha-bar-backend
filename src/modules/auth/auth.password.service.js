import connection from "../../database/connection.js";
import { sendEmail } from "../../utils/email.utils.js";
import crypto from "crypto";
import { hashPassword } from "../../utils/password.utils.js";
import lancarErro from "../../utils/error.utils.js";

class AuthPasswordService {
    async forgotPassword(email, contextoReq) {
        const emailLimpo = email.toLowerCase().trim();

        const usuario = await connection('usuarios')
            .where({ email: emailLimpo, ativo: true })
            .first();

        // Por segurança, se não achar o e-mail, podemos retornar sucesso genérico 
        // para evitar enumeração de usuários, mas mantemos o 404 se preferir o padrão antigo.
        if (!usuario) {
            lancarErro('E-mail não encontrado.', 404);
        }

        const resetToken = crypto.randomBytes(20).toString('hex');
        const resetExpires = new Date(Date.now() + 3600000); // 1 hora de validade

        // Salva o token no banco
        await connection('usuarios')
            .where({ id: usuario.id })
            .update({
                token_reset: resetToken,
                expiracao_token: resetExpires
            });

        const resetUrl = `${process.env.FRONTEND_URL}/reset/${resetToken}`;
        const message = `Você solicitou a recuperação de senha.\n\nClique no link abaixo para criar uma nova senha:\n${resetUrl}\n\nSe você não solicitou isso, ignore este e-mail.`;

        try {
            await sendEmail({
                email: usuario.email,
                subject: 'Recuperação de Senha - Sistema',
                message: message
            });

            // Log de auditoria opcional
            await connection('logs').insert({
                tipo: 'SISTEMA',
                usuario_id: usuario.id,
                metodo: contextoReq?.reqMethod || 'POST',
                endpoint: contextoReq?.reqUrl || '/forgot',
                acao: 'AUTH.FORGOT_PASSWORD',
                descricao: `Solicitação de redefinição de senha gerada para o e-mail ${usuario.email}.`,
                payload: JSON.stringify({ ip: contextoReq?.ip })
            }).catch(() => {});

        } catch (err) {
            // Se falhar o envio do e-mail, limpa o token do banco
            await connection('usuarios')
                .where({ id: usuario.id })
                .update({ token_reset: null, expiracao_token: null });

            lancarErro('Erro ao enviar e-mail de recuperação.', 500);
        }
    }

    async resetPassword(token, novaSenha) {
        // Busca usuário com token válido e que não expirou
        const usuario = await connection('usuarios')
            .where('token_reset', token)
            .andWhere('expiracao_token', '>', new Date())
            .first();

        if (!usuario) {
            lancarErro('Token inválido ou expirado.', 400);
        }

        const newPasswordHash = await hashPassword(novaSenha);

        // Atualiza a senha e limpa os campos de token
        await connection('usuarios')
            .where({ id: usuario.id })
            .update({
                senha_hash: newPasswordHash,
                token_reset: null,
                expiracao_token: null
            });
    }
}

export default new AuthPasswordService();