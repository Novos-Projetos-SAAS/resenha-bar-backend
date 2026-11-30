import { Router } from 'express';
import pedidosController from './pedidos.controller.js';
import verificarToken from '../../middlewares/auth.middleware.js';
import checkPermission from '../../middlewares/checkPermission.js';
import verificarEstabelecimentoAberto from '../../middlewares/statusLoja.middleware.js';

const rotasPedidos = Router();

rotasPedidos.use(verificarToken);
rotasPedidos.post(
    '/admin',
    checkPermission('itens_comanda.adicionar'),
    verificarEstabelecimentoAberto,
    pedidosController.criarAdmin
);

export default rotasPedidos;
