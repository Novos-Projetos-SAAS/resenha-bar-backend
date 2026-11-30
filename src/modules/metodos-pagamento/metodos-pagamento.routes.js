import { Router } from "express";
import metodosPagamentoController from "./metodos-pagamento.controller.js";
import verificarToken from "../../middlewares/auth.middleware.js";
import checkPermission from "../../middlewares/checkPermission.js";

const rotasMetodosPagamento = Router();

rotasMetodosPagamento.use(verificarToken);

rotasMetodosPagamento.get("/", metodosPagamentoController.listarTodos);
rotasMetodosPagamento.get("/:id", checkPermission("metodos_pagamento.listar"), metodosPagamentoController.listarPorId);
rotasMetodosPagamento.post("/", checkPermission("metodos_pagamento.criar"), metodosPagamentoController.criar);
rotasMetodosPagamento.patch("/:id", checkPermission("metodos_pagamento.editar"), metodosPagamentoController.editar);
rotasMetodosPagamento.patch("/:id/inativar", checkPermission("metodos_pagamento.status"), metodosPagamentoController.inativar);
rotasMetodosPagamento.patch("/:id/reativar", checkPermission("metodos_pagamento.status"), metodosPagamentoController.reativar);

export default rotasMetodosPagamento;
