import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import verificarToken from '../../middlewares/auth.middleware.js';
import checkPermission from '../../middlewares/checkPermission.js';
import { consultarCnpj } from './cnpj.service.js';
import { listarFornecedores, obterFornecedor, criarFornecedor, editarFornecedor, alterarStatusFornecedor } from './fornecedores.service.js';

const router = Router();
router.use(verificarToken);
const responder = (fn, status = 200) => async (req, res, next) => {
    try { res.status(status).json({ status: 'success', data: await fn(req) }); }
    catch (error) { next(error); }
};
router.get('/cnpj/:cnpj', checkPermission('fornecedores.consultar_cnpj'), rateLimit({
    windowMs: 60000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false,
    message: { status: 'error', message: 'Limite de consultas atingido. Tente novamente em instantes.' }
}), responder(async req => ({ fornecedor: await consultarCnpj(req.params.cnpj) })));
router.get('/', checkPermission('fornecedores.listar'), responder(req => listarFornecedores(req.query)));
router.get('/:id', checkPermission('fornecedores.listar'), responder(async req => ({ fornecedor: await obterFornecedor(req.params.id) })));
router.post('/', checkPermission('fornecedores.gerenciar'), responder(async req => ({ fornecedor: await criarFornecedor(req.body, req.usuario.id) }), 201));
router.patch('/:id', checkPermission('fornecedores.gerenciar'), responder(async req => ({ fornecedor: await editarFornecedor(req.params.id, req.body, req.usuario.id) })));
router.patch('/:id/status', checkPermission('fornecedores.gerenciar'), responder(async req => ({ fornecedor: await alterarStatusFornecedor(req.params.id, req.body?.ativo, req.usuario.id) })));
export default router;
