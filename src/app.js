import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import routes from './routes/index.js';
import errorHandler from './middlewares/errorHandler.js';
import injetarContexto from './middlewares/contexto.middleware.js';
import { limiterGlobal } from './middlewares/rateLimiter.middleware.js';
import { obterOrigensPermitidas } from './config/origens.js';

const app = express();

app.set('trust proxy', 1);

const origensPermitidas = obterOrigensPermitidas();

app.use(cors({
    origin: origensPermitidas,
    credentials: true
}));

app.use(limiterGlobal);
app.use(express.json());
app.use(cookieParser());
app.use(injetarContexto);
app.use('/api', routes);
app.use(errorHandler);

export default app;
