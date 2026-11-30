import { Router } from "express";
import conviteController from "./convite.controller.js";
import verificarToken from "../../middlewares/auth.middleware.js";
import checkPermission  from "../../middlewares/checkPermission.js";

const rotasConviteCadastro = Router();

rotasConviteCadastro.post('/gerar', verificarToken, checkPermission('convites.gerar'), conviteController.gerarConvite);
rotasConviteCadastro.post('/consumir', conviteController.cadastrarPorConvite);


export default rotasConviteCadastro;