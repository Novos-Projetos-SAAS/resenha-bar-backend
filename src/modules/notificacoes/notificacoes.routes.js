import { Router } from 'express';
import verificarToken from '../../middlewares/auth.middleware.js';
import notificacoesController from './notificacoes.controller.js';

const rotasNotificacoes = Router();

rotasNotificacoes.use(verificarToken);
rotasNotificacoes.get('/', notificacoesController.listar);
rotasNotificacoes.get('/resumo', notificacoesController.resumo);
rotasNotificacoes.patch('/lidas', notificacoesController.marcarTodasLidas);
rotasNotificacoes.get('/preferencias', notificacoesController.obterPreferencias);
rotasNotificacoes.put('/preferencias', notificacoesController.salvarPreferencias);
rotasNotificacoes.patch('/:id/lida', notificacoesController.marcarLida);

export default rotasNotificacoes;
