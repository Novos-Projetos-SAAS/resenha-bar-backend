import { Router } from "express";
import statusLojaController from "./status-loja.controller.js";
import verificarToken from "../../middlewares/auth.middleware.js";
import checkPermission from "../../middlewares/checkPermission.js";

const rotasStatusLoja = Router();

// Consulta pública e enxuta para cardápio, QR Code e telas de atendimento.
rotasStatusLoja.get('/', statusLojaController.buscarPublico);

// Dados completos da página administrativa de configurações.
rotasStatusLoja.get(
    '/configuracoes',
    verificarToken,
    checkPermission('loja.configurar'),
    statusLojaController.buscarConfiguracoes
);

// Somente usuários com loja.status podem abrir ou fechar o estabelecimento.
rotasStatusLoja.patch(
    '/',
    verificarToken,
    checkPermission('loja.status'),
    statusLojaController.alterarStatus
);

export default rotasStatusLoja;
