import { Router } from "express";

import categoriasController from "./categorias.controller.js";

import verificarToken from "../../middlewares/auth.middleware.js";
import checkPermission from '../../middlewares/checkPermission.js';

const rotasCategorias = Router();

rotasCategorias.use(verificarToken);

// ROTA: get /api/categorias
rotasCategorias.get('/', checkPermission('categorias_alimentos.listar'), categoriasController.listarCliente);

// ROTA: get /api/categorias
rotasCategorias.get('/admin', checkPermission('categorias_alimentos.listar'), categoriasController.listarAdmin);

// ROTA: get /api/categorias/:id
rotasCategorias.get('/:id', checkPermission('categorias_alimentos.listar'), categoriasController.listarPorId);

// ROTA: post /api/categorias 
rotasCategorias.post('/', checkPermission('categorias_alimentos.criar'), categoriasController.criar);

// ROTA: patch /api/categorias/:id
rotasCategorias.patch('/:id', checkPermission('categorias_alimentos.editar'), categoriasController.editar);

// ROTA: patch /api/categorias/:id/inativar
rotasCategorias.patch('/:id/inativar', checkPermission('categorias_alimentos.status'), categoriasController.inativar);

// ROTA: patch /api/categorias/:id/reativar
rotasCategorias.patch('/:id/reativar', checkPermission('categorias_alimentos.status'), categoriasController.reativar);

export default rotasCategorias;