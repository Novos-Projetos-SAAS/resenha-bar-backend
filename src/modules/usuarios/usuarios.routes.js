import { Router } from 'express';
import usuarioController from './usuarios.controller.js';
import verificarToken from '../../middlewares/auth.middleware.js';
import checkPermission from '../../middlewares/checkPermission.js'; // Importando o middleware

import { protegerStatusNaEdicao } from './usuarios-status-guard.js';

const rotasUsuarios = Router();

// Aplica o middleware de verificação de token para todas as rotas
// (Garante que ninguém crie funcionários de fora do sistema)

// ALTERAÇÃO: A rota de criação de usuários não precisa de autenticação, pois é a primeira rota que será acessada para criar o primeiro usuário do sistema.
// rotasUsuarios.post('/', usuarioController.criar);

rotasUsuarios.use(verificarToken);

// Rota: POST /api/usuarios/
rotasUsuarios.post('/', checkPermission('usuarios.criar'), usuarioController.criar);

// Rota: GET /api/usuarios/
rotasUsuarios.get('/', checkPermission('usuarios.listar'), usuarioController.listarTodos);

// Rota: GET /api/usuarios/:id
rotasUsuarios.get('/:id', checkPermission('usuarios.visualizar'), usuarioController.listarPorId);

// Rota: PATCH /api/usuarios/:id
rotasUsuarios.patch('/:id', checkPermission('usuarios.editar'), protegerStatusNaEdicao(checkPermission), usuarioController.editar);

// ROTA: PATCH /api/usuarios/:id/inativar
// Permissão de status controlando o Soft Delete
rotasUsuarios.patch('/:id/inativar', checkPermission('usuarios.status'), usuarioController.inativar);

// ROTA: PATCH /api/usuarios/:id/reativar
rotasUsuarios.patch('/:id/reativar', checkPermission('usuarios.status'), usuarioController.reativar);

export default rotasUsuarios;