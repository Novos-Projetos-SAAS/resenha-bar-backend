import { Router } from 'express';
import vendasController from './vendas.controller.js';
import verificarToken from '../../middlewares/auth.middleware.js';
import checkPermission from '../../middlewares/checkPermission.js';

const rotasVendas = Router();
rotasVendas.use(verificarToken);
rotasVendas.get('/', checkPermission('vendas.listar'), vendasController.listarTodos);
rotasVendas.get('/:id', checkPermission('vendas.visualizar'), vendasController.listarPorId);
rotasVendas.patch('/:id/cancelar', checkPermission('vendas.cancelar'), vendasController.cancelar);

export default rotasVendas;
