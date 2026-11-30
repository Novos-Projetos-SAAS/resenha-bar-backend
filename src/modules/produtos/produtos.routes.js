import { Router } from 'express';
import produtosController from './produtos.controller.js';
import verificarToken from '../../middlewares/auth.middleware.js';
import checkPermission from '../../middlewares/checkPermission.js';

const rotasProdutos = Router();

// Todas as rotas abaixo pertencem ao painel administrativo.
rotasProdutos.use(verificarToken);

// Opções de categoria ficam antes de /:id para não serem interpretadas como identificador.
rotasProdutos.get(
    '/categorias-opcoes',
    checkPermission('alimentos.listar'),
    produtosController.listarCategoriasAtivas
);

rotasProdutos.get('/', checkPermission('alimentos.listar'), produtosController.listarTodos);
rotasProdutos.get('/:id', checkPermission('alimentos.listar'), produtosController.listarPorId);
rotasProdutos.post('/', checkPermission('alimentos.criar'), produtosController.criar);
rotasProdutos.patch('/:id', checkPermission('alimentos.editar'), produtosController.editar);
rotasProdutos.patch('/:id/inativar', checkPermission('alimentos.status'), produtosController.inativar);
rotasProdutos.patch('/:id/reativar', checkPermission('alimentos.status'), produtosController.reativar);

export default rotasProdutos;
