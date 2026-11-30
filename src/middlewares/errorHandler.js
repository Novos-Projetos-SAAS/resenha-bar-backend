import chalk from 'chalk';
import logSymbols from 'log-symbols';
import connection from '../database/connection.js';

export default async function errorHandler(err, req, res, next) {
    let statusCode = err.statusCode || 500;
    let message = err.message || 'Erro interno no servidor';

    if (err.code === '23505') {
        statusCode = 409;
        message = 'Conflito de dados: este registro já existe no sistema.';
    }

    const status = statusCode >= 500 ? 'error' : 'fail';
    const timestamp = new Date().toISOString();

    console.error(`\n${logSymbols.error} ${chalk.red(`[${timestamp}] Erro em ${req.method} ${req.originalUrl}`)}`);
    console.error(chalk.red(`Mensagem: ${message}`));

    if (statusCode >= 500) {
        console.error(chalk.red(err.stack));
    }
    console.error(chalk.gray('--------------------------------------------------\n'));

    const safeBody = { ...req.body };
    if (safeBody.senha) safeBody.senha = '***OCULTO***';
    if (safeBody.senhaConfirmacao) safeBody.senhaConfirmacao = '***OCULTO***';

    try {
        await connection('logs').insert({
            tipo: 'ERRO',
            usuario_id: req.usuario?.id || null,
            metodo: req.method,
            endpoint: req.originalUrl,
            acao: 'SISTEMA.ERRO',
            descricao: message,
            payload: JSON.stringify({
                stack: process.env.NODE_ENV === 'production' ? 'Oculto em produção' : err.stack,
                body: safeBody,
                params: req.params,
                query: req.query
            })
        });
    } catch (dbError) {
        console.error(`${logSymbols.warning} ${chalk.yellow('Falha ao gravar log de erro no banco:')} ${dbError.message}`);
    }

    const mensagemCliente = statusCode >= 500 && process.env.NODE_ENV === 'production'
        ? 'Ocorreu um erro interno no servidor. Nossa equipe técnica foi notificada.'
        : message;

    const resposta = {
        status,
        message: mensagemCliente
    };
    if (err.detalhes) resposta.details = err.detalhes;

    return res.status(statusCode).json(resposta);
}
