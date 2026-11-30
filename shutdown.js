import chalk from 'chalk';
import logSymbols from 'log-symbols';
import connection from '../database/connection.js';

/**
 * Função para encerrar a aplicação de forma limpa,
 * fechando conexões com o banco e outros recursos.
 * @param {import('http').Server} server - A instância do servidor HTTP.
 * @param {string} signal - O sinal que iniciou o shutdown (ex: 'SIGINT').
 */
export function gracefulShutdown(server, signal) {
    console.info(`\n${logSymbols.info} ${chalk.cyan(`Sinal (${signal}) recebido. Fechando o servidor HTTP...`)}`);

    server.close(async () => {
        console.info(`${logSymbols.info} ${chalk.cyan('Servidor HTTP fechado.')}`);

        try {
            await connection.destroy();
            console.info(`${logSymbols.success} ${chalk.green('Conexão com o banco de dados fechada com sucesso.')}`);
            process.exit(0);
        } catch (error) {
            console.error(`${logSymbols.error} ${chalk.red('Erro ao fechar a conexão com o banco:')}`, error);
            process.exit(1);
        }
    });
}

/**
 * Configura os listeners para os sinais de encerramento do processo.
 * @param {import('http').Server} server - A instância do servidor HTTP.
 */
export function setupShutdownHandlers(server) {
    // O 'SIGINT' é o sinal enviado quando você aperta CTRL+C no terminal
    process.on('SIGINT', () => gracefulShutdown(server, 'SIGINT'));

    // O 'SIGTERM' é um sinal de término mais "gentil", usado por muitas ferramentas de deploy e pelo nodemon
    process.on('SIGTERM', () => gracefulShutdown(server, 'SIGTERM'));
}