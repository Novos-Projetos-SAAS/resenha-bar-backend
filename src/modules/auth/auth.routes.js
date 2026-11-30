import { Router } from "express";

import authController from "./auth.controller.js";
import authPasswordController from "./auth.password.controller.js";

import verificarToken from "../../middlewares/auth.middleware.js";

import { limiterLogin } from "../../middlewares/rateLimiter.middleware.js";

const rotasAuth = Router();



// Rota: POST /api/auth/login
rotasAuth.post("/login", limiterLogin, authController.login);

// Rota: POST /api/auth/password/forgot
rotasAuth.post("/password/forgot", authPasswordController.forgot);

// Rota: POST /api/auth/password/reset/:token
rotasAuth.post("/password/reset/:token", authPasswordController.reset);

rotasAuth.use(verificarToken); // Aplica o middleware de verificação de token para todas as rotas abaixo

// Rota: POST /api/auth/logout
rotasAuth.post("/logout", authController.logout);

// Rota: GET /api/auth/me
rotasAuth.get("/me", authController.me);

export default rotasAuth;
