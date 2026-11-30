import { Router } from 'express';
import caixasController from './caixas.controller.js';
import verificarToken from '../../middlewares/auth.middleware.js';
import checkPermission from '../../middlewares/checkPermission.js';

const rotasCaixas = Router();
rotasCaixas.use(verificarToken);
rotasCaixas.get('/atual', checkPermission('caixas.visualizar'), caixasController.buscarStatusAtual);
rotasCaixas.post('/abrir', checkPermission('caixas.abrir'), caixasController.abrir);
rotasCaixas.patch('/fechar', checkPermission('caixas.fechar'), caixasController.fechar);
rotasCaixas.post('/movimentacao', checkPermission('caixas.movimentar'), caixasController.registrarMovimentoManual);
rotasCaixas.get('/movimentacoes', checkPermission('caixas.visualizar'), caixasController.listarMovimentacoes);
rotasCaixas.post('/venda-rapida', checkPermission('vendas.criar'), caixasController.vendaRapida);

export default rotasCaixas;
