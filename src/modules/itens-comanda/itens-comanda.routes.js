import { Router } from 'express';
import itensComandaController from './itens-comanda.controller.js';
import verificarToken from '../../middlewares/auth.middleware.js';
import checkPermission from '../../middlewares/checkPermission.js';
import verificarEstabelecimentoAberto from '../../middlewares/statusLoja.middleware.js';

import { exigirPermissaoReposicao } from '../estoque/consumo-comanda.service.js';

const rotasItensComanda = Router();

// Autoatendimento usa /publico/pedidos com sessão QR. Rota antiga exige autenticação.
rotasItensComanda.use(verificarToken);
rotasItensComanda.post('/', checkPermission('itens_comanda.adicionar'), verificarEstabelecimentoAberto, itensComandaController.adicionarItem);


rotasItensComanda.post('/admin', checkPermission('itens_comanda.adicionar'), verificarEstabelecimentoAberto, itensComandaController.adicionarItem);

rotasItensComanda.get('/comanda/:id', checkPermission('comandas.listar'), itensComandaController.listarPorComanda);

rotasItensComanda.get('/fila/cozinha', checkPermission('cozinha.fila'), itensComandaController.listarFilaCozinha);

rotasItensComanda.patch('/:id/status', checkPermission('cozinha.status'), itensComandaController.atualizarStatus);

rotasItensComanda.delete('/:id', checkPermission('itens_comanda.remover'), exigirPermissaoReposicao(checkPermission), itensComandaController.removerItem);

export default rotasItensComanda;