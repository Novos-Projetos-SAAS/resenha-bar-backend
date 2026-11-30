import { Router } from 'express';
import itensComandaController from './itens-comanda.controller.js';
import verificarToken from '../../middlewares/auth.middleware.js';
import checkPermission from '../../middlewares/checkPermission.js';
import verificarEstabelecimentoAberto from '../../middlewares/statusLoja.middleware.js';

const rotasItensComanda = Router();

// Autoatendimento
rotasItensComanda.post('/', verificarEstabelecimentoAberto, itensComandaController.adicionarItem);

// Administrativo
rotasItensComanda.use(verificarToken);


rotasItensComanda.post('/admin', checkPermission('itens_comanda.adicionar'), verificarEstabelecimentoAberto, itensComandaController.adicionarItem);

rotasItensComanda.get('/comanda/:id', checkPermission('comandas.listar'), itensComandaController.listarPorComanda);

rotasItensComanda.get('/fila/cozinha', checkPermission('cozinha.fila'), itensComandaController.listarFilaCozinha);

rotasItensComanda.patch('/:id/status', checkPermission('cozinha.status'), itensComandaController.atualizarStatus);

rotasItensComanda.delete('/:id', checkPermission('itens_comanda.remover'), itensComandaController.removerItem);

export default rotasItensComanda;