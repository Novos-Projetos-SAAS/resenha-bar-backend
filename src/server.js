import 'dotenv/config';

import chalk from 'chalk';
import logSymbols from 'log-symbols';
import http from 'http';
import app from './app.js';
import './database/connection.js';
import inicializarSocket from './socket.js';
import './cron/inatividade.cron.js';
import './cron/estoque-alertas.cron.js';

const PORT = process.env.PORT || 3333;
const HOST = process.env.HOST || '0.0.0.0';

const server = http.createServer(app);
inicializarSocket(server);

server.listen(PORT, HOST, () => {
    console.log('\n--------------------------------------------------');
    console.log(
        `${logSymbols.success} ${chalk.green.bold(`Servidor Express rodando em ${HOST}:${PORT}`)}`
    );
    console.log(
        `${logSymbols.info}  ${chalk.cyan('WebSockets (Socket.io) acoplados e ativados')}`
    );
    console.log(
        `${logSymbols.info}  ${chalk.yellow('Vigia de inatividade das mesas (Cron) iniciado')}`
    );
    console.log('--------------------------------------------------\n');
});
