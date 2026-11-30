import { Router } from 'express';
import cargosController from './cargos.controller.js';

import verificarToken from '../../middlewares/auth.middleware.js';
import checkPermission from '../../middlewares/checkPermission.js';

const rotasCargos = Router();

rotasCargos.use(verificarToken);

// ROTA: get /api/cargos
rotasCargos.get('/', checkPermission('cargos.listar'), cargosController.listarTodos);

// ROTA: get /api/cargos/:id
rotasCargos.get('/:id', checkPermission('cargos.listar'), cargosController.listarPorId);

// ROTA: post /api/cargos
rotasCargos.post('/', checkPermission('cargos.criar'), cargosController.criar);

// ROTA: patch /api/cargos/:id
rotasCargos.patch('/:id', checkPermission('cargos.editar'), cargosController.editar);

// ROTA: patch /api/cargos/:id/inativar
rotasCargos.patch('/:id/inativar', checkPermission('cargos.status'), cargosController.inativar);

// ROTA: patch /api/cargos/:id/reativar
rotasCargos.patch('/:id/reativar', checkPermission('cargos.status'), cargosController.reativar);

export default rotasCargos;