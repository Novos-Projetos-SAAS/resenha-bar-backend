import { Resend } from 'resend';

// A falta de credenciais de e-mail não deve impedir o uso do estoque ou das vendas.
let resend;

export const sendEmail = async ({ email, subject, message }) => {
    try {
        if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
            throw Object.assign(new Error('Serviço de e-mail não configurado.'), {statusCode:503});
        }
        resend ??= new Resend(process.env.RESEND_API_KEY);
        const resultado = await resend.emails.send({
            from: process.env.EMAIL_FROM, // Ex: "Resenha Espetos <nao-responde@seudominio.com>"
            to: email,
            reply_to: process.env.EMAIL_REPLY_TO,
            subject: subject,
            text: message
        });
        if (resultado.error) throw new Error('Não foi possível enviar o e-mail.');
    } catch (error) {
        console.error('Erro ao enviar e-mail (Resend):', error);
        throw error;
    }
};