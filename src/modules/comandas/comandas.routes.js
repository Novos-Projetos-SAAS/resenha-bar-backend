import { Router } from 'express';

import comandasController from './comandas.controller.js';

import verificarToken from '../../middlewares/auth.middleware.js';
import checkPermission from '../../middlewares/checkPermission.js';
import verificarEstabelecimentoAberto from '../../middlewares/statusLoja.middleware.js';

import { exigirPermissaoReposicao } from '../estoque/consumo-comanda.service.js';

const rotasComandas = Router();

// Autoatendimento moderno usa sessão pública QR; rota legada é administrativa.
rotasComandas.use(verificarToken);
rotasComandas.post('/', checkPermission('comandas.abrir'), verificarEstabelecimentoAberto, comandasController.abrir);

rotasComandas.post('/abrir', checkPermission('comandas.abrir'), verificarEstabelecimentoAberto, comandasController.abrir);

rotasComandas.get('/', checkPermission('comandas.listar'), comandasController.listarTodos);

rotasComandas.get('/:id', checkPermission('comandas.listar'), comandasController.listarPorId);

// Aberta -> Aguardando Pagamento
rotasComandas.patch('/:id/solicitar-pagamento', checkPermission('comandas.fechar'), comandasController.solicitarPagamento);

// Aberta/Aguardando Pagamento -> Paga
rotasComandas.patch('/:id/fechar', checkPermission('comandas.fechar'), comandasController.fechar);

rotasComandas.patch('/:id/cancelar', checkPermission('comandas.cancelar'), exigirPermissaoReposicao(checkPermission), comandasController.cancelar);

export default rotasComandas;