import { Router } from "express";
import PermissaoController from "./permissoes.controller.js";
import verificarToken from "../../middlewares/auth.middleware.js";
import checkPermission from "../../middlewares/checkPermission.js";

const rotasPermissoes = Router();

// Protege todas as rotas de permissões com autenticação JWT
rotasPermissoes.use(verificarToken);

// 1. Catálogo geral
rotasPermissoes.get("/permissoes", checkPermission("permissoes.visualizar"), PermissaoController.listarTodas);

// 2. Por usuário (GET para carregar os switches no front / PUT para salvar)
rotasPermissoes.get("/usuarios/:id/permissoes", checkPermission("permissoes.visualizar"), PermissaoController.buscarPorUsuario);
rotasPermissoes.patch("/usuarios/:id/permissoes", checkPermission("permissoes.editar"), PermissaoController.sincronizar);

export default rotasPermissoes;