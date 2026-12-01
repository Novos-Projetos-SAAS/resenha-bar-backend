import { Router } from 'express';
import vendasController from './vendas.controller.js';
import verificarToken from '../../middlewares/auth.middleware.js';
import checkPermission from '../../middlewares/checkPermission.js';

import { validarReposicao } from '../estoque/consumo-comanda.service.js';

function protegerReposicao(req,res,next) {
    try {
        const dados=validarReposicao({repor_estoque:req.body?.repor_estoque,motivo:req.body?.motivo_reposicao});
        return dados.repor_estoque ? checkPermission('estoque.estornar')(req,res,next) : next();
    } catch(e){next(e);}
}
const rotasVendas = Router();
rotasVendas.use(verificarToken);
rotasVendas.get('/', checkPermission('vendas.listar'), vendasController.listarTodos);
rotasVendas.get('/:id', checkPermission('vendas.visualizar'), vendasController.listarPorId);
rotasVendas.patch('/:id/cancelar', checkPermission('vendas.cancelar'), protegerReposicao, vendasController.cancelar);

export default rotasVendas;
