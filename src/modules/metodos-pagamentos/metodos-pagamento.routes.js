import { Router } from 'express';
import metodosPagamentoController from './metodos-pagamento.controller.js';
import verificarToken from '../../middlewares/auth.middleware.js';
import checkPermission from '../../middlewares/checkPermission.js'; // Importando o middleware

const rotasMetodosPagamento = Router();

// Aplica a proteção de token em todas as rotas
rotasMetodosPagamento.use(verificarToken);

// ROTA: get /api/metodos-pagamento
// rotasMetodosPagamento.get('/', checkPermission('metodos_pagamento.listar'), metodosPagamentoController.listarTodos); 
rotasMetodosPagamento.get('/', metodosPagamentoController.listarTodos); 

// ROTA: get /api/metodos-pagamento/:id
rotasMetodosPagamento.get('/:id', checkPermission('metodos_pagamento.listar'), metodosPagamentoController.listarPorId); 

// ROTA: post /api/metodos-pagamento
rotasMetodosPagamento.post('/', checkPermission('metodos_pagamento.criar'), metodosPagamentoController.criar);

// ROTA: patch /api/metodos-pagamento/:id
rotasMetodosPagamento.patch('/:id', checkPermission('metodos_pagamento.editar'), metodosPagamentoController.editar);

// ROTA: patch /api/metodos-pagamento/:id/inativar
// Permissão de status controlando o Soft Delete
rotasMetodosPagamento.patch('/:id/inativar', checkPermission('metodos_pagamento.status'), metodosPagamentoController.inativar);

// ROTA: patch /api/metodos-pagamento/:id/reativar
rotasMetodosPagamento.patch('/:id/reativar', checkPermission('metodos_pagamento.status'), metodosPagamentoController.reativar);

export default rotasMetodosPagamento;