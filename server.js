import http from 'http';
import 'dotenv/config';
import chalk from 'chalk';
import logSymbols from 'log-symbols';
import { Server as SocketIOServer } from 'socket.io';

import app from './app.js';
import { setupShutdownHandlers } from './utils/shutdown.js';
import { obterOrigensPermitidas } from './src/config/origens.js';

const server = http.createServer(app);

const io = new SocketIOServer(server, {
    cors: {
        origin: obterOrigensPermitidas(),
        methods: ['GET', 'POST'],
        credentials: true
    },
});

const PORT = process.env.PORT || 3333;

server.listen(PORT, () => {
    console.log(`\n${logSymbols.success} ${chalk.green(`Servidor rodando na porta ${PORT}`)}`);
    console.log(`${logSymbols.info} ${chalk.blue('Documentação disponível em /api/docs')}\n`);
});

setupShutdownHandlers(server);
