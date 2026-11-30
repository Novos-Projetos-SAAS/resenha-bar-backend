import { Router } from "express";
import dadosEmpresaController from "./dados-empresa.controller.js";
import verificarToken from "../../middlewares/auth.middleware.js";
import checkPermission from "../../middlewares/checkPermission.js";

const rotasDadosEmpresa = Router();

/*
 * Todas as rotas abaixo exigem usuário autenticado.
 */
rotasDadosEmpresa.use(verificarToken);

/*
 * GET /api/dados-empresa
 *
 * Carrega os dados para preencher o formulário.
 */
rotasDadosEmpresa.get(
    "/",
    checkPermission("loja.configurar"),
    dadosEmpresaController.buscar
);

/*
 * PATCH /api/dados-empresa
 *
 * Cadastra ou atualiza os dados da empresa.
 */
rotasDadosEmpresa.patch(
    "/",
    checkPermission("loja.configurar"),
    dadosEmpresaController.salvar
);

export default rotasDadosEmpresa;