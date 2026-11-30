import { Router } from 'express';

import comandasController from './comandas.controller.js';

import verificarToken from '../../middlewares/auth.middleware.js';
import checkPermission from '../../middlewares/checkPermission.js';
import verificarEstabelecimentoAberto from '../../middlewares/statusLoja.middleware.js';

const rotasComandas = Router();

// Autoatendimento.
rotasComandas.post('/', verificarEstabelecimentoAberto, comandasController.abrir);

// Daqui para baixo precisa autenticação.
rotasComandas.use(verificarToken);

rotasComandas.post('/abrir', checkPermission('comandas.abrir'), verificarEstabelecimentoAberto, comandasController.abrir);

rotasComandas.get('/', checkPermission('comandas.listar'), comandasController.listarTodos);

rotasComandas.get('/:id', checkPermission('comandas.listar'), comandasController.listarPorId);

// Aberta -> Aguardando Pagamento
rotasComandas.patch('/:id/solicitar-pagamento', checkPermission('comandas.fechar'), comandasController.solicitarPagamento);

// Aberta/Aguardando Pagamento -> Paga
rotasComandas.patch('/:id/fechar', checkPermission('comandas.fechar'), comandasController.fechar);

rotasComandas.patch('/:id/cancelar', checkPermission('comandas.cancelar'), comandasController.cancelar);

export default rotasComandas;