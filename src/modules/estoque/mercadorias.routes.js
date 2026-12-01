import { Router } from 'express';
import verificarToken from '../../middlewares/auth.middleware.js';
import checkPermission from '../../middlewares/checkPermission.js';
import { listarMercadorias, resumoMercadorias, obterMercadoria, listarOpcoes, criarMercadoria, editarMercadoria, alterarStatusMercadoria, criarCategoria, editarCategoria, alterarStatusCategoria } from './mercadorias.service.js';

import { permissaoManual } from './movimentacoes.validation.js';
import { criarMovimentacaoManual, listarHistorico, detalharOperacao } from './movimentacoes.service.js';

import { listarEmbalagens, criarEmbalagem, statusEmbalagem, listarProdutosFichas, obterFicha, salvarFicha } from './fichas.service.js';

import { listarInventarios, obterInventario, criarInventario, salvarContagens, revisarReferencias, finalizarInventario, cancelarInventario } from './inventario.service.js';

import { listarReposicao } from './reposicao.service.js';

const router = Router();
router.use(verificarToken);
const responder = (fn, status = 200) => async (req, res, next) => {
    try { res.status(status).json({ status: 'success', data: await fn(req) }); }
    catch (error) { next(error); }
};
const listar = checkPermission('estoque.listar');
const configurar = checkPermission('estoque.configurar');
router.get('/resumo', listar, responder(resumoMercadorias));
router.get('/opcoes', listar, responder(listarOpcoes));
router.get('/itens', listar, responder(req => listarMercadorias(req.query)));
router.get('/itens/:id', listar, responder(async req => ({ item: await obterMercadoria(req.params.id) })));
router.post('/itens', configurar, responder(async req => ({ item: await criarMercadoria(req.body, req.usuario.id) }), 201));
router.patch('/itens/:id', configurar, responder(async req => ({ item: await editarMercadoria(req.params.id, req.body, req.usuario.id) })));
router.patch('/itens/:id/status', configurar, responder(async req => ({ item: await alterarStatusMercadoria(req.params.id, req.body?.ativo, req.usuario.id) })));
router.post('/categorias', configurar, responder(async req => ({ categoria: await criarCategoria(req.body, req.usuario.id) }), 201));
router.patch('/categorias/:id', configurar, responder(async req => ({ categoria: await editarCategoria(req.params.id, req.body, req.usuario.id) })));
router.patch('/categorias/:id/status', configurar, responder(async req => ({ categoria: await alterarStatusCategoria(req.params.id, req.body?.ativo, req.usuario.id) })));
router.get('/movimentacoes', checkPermission('estoque.historico'), responder(req => listarHistorico(req.query)));
router.get('/operacoes/:id', checkPermission('estoque.historico'), responder(req => detalharOperacao(req.params.id)));
router.post('/movimentacoes', (req, res, next) => {
    try { return checkPermission(permissaoManual(req.body?.tipo))(req, res, next); }
    catch (error) { next(error); }
}, async (req, res, next) => {
    try {
        const data = await criarMovimentacaoManual(req.body, req.usuario.id);
        res.status(data.repetida ? 200 : 201).json({ status: 'success', data });
    } catch (error) { next(error); }
});
router.get('/itens/:id/embalagens', listar, responder(async req => ({ embalagens: await listarEmbalagens(req.params.id) })));
router.post('/itens/:id/embalagens', configurar, responder(async req => ({ embalagem: await criarEmbalagem(req.params.id, req.body, req.usuario.id) }), 201));
router.patch('/embalagens/:id/status', configurar, responder(async req => ({ embalagem: await statusEmbalagem(req.params.id, req.body?.ativo, req.usuario.id) })));
router.get('/fichas', listar, responder(req => listarProdutosFichas(req.query)));
router.get('/fichas/:id', listar, responder(req => obterFicha(req.params.id)));
router.put('/fichas/:id', configurar, responder(req => salvarFicha(req.params.id, req.body, req.usuario.id)));
const inventariar = checkPermission('estoque.inventario');
router.get('/inventarios',listar,inventariar,responder(req=>listarInventarios(req.query)));
router.get('/inventarios/:id',listar,inventariar,responder(req=>obterInventario(req.params.id)));
router.post('/inventarios',listar,inventariar,responder(req=>criarInventario(req.body,req.usuario.id),201));
router.put('/inventarios/:id/contagens',listar,inventariar,responder(req=>salvarContagens(req.params.id,req.body,req.usuario.id)));
router.patch('/inventarios/:id/revisar',listar,inventariar,responder(req=>revisarReferencias(req.params.id,req.body,req.usuario.id)));
router.patch('/inventarios/:id/finalizar',listar,inventariar,checkPermission('estoque.ajustar'),responder(req=>finalizarInventario(req.params.id,req.body,req.usuario.id)));
router.patch('/inventarios/:id/cancelar',listar,inventariar,responder(req=>cancelarInventario(req.params.id,req.body,req.usuario.id)));
router.get('/reposicao',listar,responder(req=>listarReposicao(req.query)));
export default router;
