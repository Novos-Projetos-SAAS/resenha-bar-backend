import { Router } from 'express';
import publicoController from './publico.controller.js';
import verificarSessaoPublica from './publico.middleware.js';
import { impedirCachePublico } from './publico-session-cookie.js';

const rotasPublicas = Router();

rotasPublicas.use(impedirCachePublico);

rotasPublicas.get('/estabelecimento', publicoController.estabelecimento);
rotasPublicas.get('/mesas/:qrToken', publicoController.mesa);
rotasPublicas.post('/sessoes', publicoController.criarSessao);

rotasPublicas.get('/sessoes/me', verificarSessaoPublica, publicoController.sessaoAtual);
rotasPublicas.get('/cardapio', verificarSessaoPublica, publicoController.cardapio);
rotasPublicas.post('/pedidos', verificarSessaoPublica, publicoController.criarPedido);
rotasPublicas.get('/pedidos/me', verificarSessaoPublica, publicoController.meusPedidos);
rotasPublicas.get('/comanda/resumo', verificarSessaoPublica, publicoController.resumoComanda);
rotasPublicas.post('/comanda/solicitar-conta', verificarSessaoPublica, publicoController.solicitarConta);

export default rotasPublicas;
