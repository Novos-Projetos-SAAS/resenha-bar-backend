import { Router } from 'express';
import rotasUsuarios from '../modules/usuarios/usuarios.routes.js';
import rotasAuth from '../modules/auth/auth.routes.js';
import rotasCategorias from '../modules/categorias/categorias.routes.js';
import rotasProdutos from '../modules/produtos/produtos.routes.js';
import rotasMetodosPagamento from '../modules/metodos-pagamentos/metodos-pagamento.routes.js';
import rotasStatusLoja from '../modules/status-loja/status-loja.routes.js';
import rotasDadosEmpresa from '../modules/dados-empresa/dados-empresa.routes.js';
import rotasCargos from '../modules/cargos/cargos.routes.js';
import rotasMesas from '../modules/mesas/mesas.routes.js';
import rotasComandas from '../modules/comandas/comandas.routes.js';
import rotasItensComanda from '../modules/itens-comanda/itens-comanda.routes.js';
import rotasCaixas from '../modules/caixas/caixas.routes.js';
import rotasVendas from '../modules/vendas/vendas.routes.js';
import rotasConviteCadastro from '../modules/convites/convite.routes.js';
import rotasPermissoes from '../modules/permissoes/permissoes.routes.js';
import rotasCardapio from '../modules/cardapio/cardapio.routes.js';
import rotasPublicas from '../modules/publico/publico.routes.js';
import rotasPedidos from '../modules/pedidos/pedidos.routes.js';
import rotasNotificacoes from '../modules/notificacoes/notificacoes.routes.js';

import rotasFornecedores from '../modules/fornecedores/fornecedores.routes.js';

import rotasEstoque from '../modules/estoque/mercadorias.routes.js';

const routes = Router();
routes.use('/estoque', rotasEstoque);
routes.use('/fornecedores', rotasFornecedores);
routes.use('/publico', rotasPublicas);
routes.use('/usuarios', rotasUsuarios);
routes.use('/auth', rotasAuth);
routes.use('/categorias', rotasCategorias);
routes.use('/cardapio', rotasCardapio);
routes.use('/produtos', rotasProdutos);
routes.use('/metodos-pagamento', rotasMetodosPagamento);
routes.use('/status-loja', rotasStatusLoja);
routes.use('/dados-empresa', rotasDadosEmpresa);
routes.use('/cargos', rotasCargos);
routes.use('/mesas', rotasMesas);
routes.use('/comandas', rotasComandas);
routes.use('/itens-comanda', rotasItensComanda);
routes.use('/pedidos', rotasPedidos);
routes.use('/notificacoes', rotasNotificacoes);
routes.use('/caixa', rotasCaixas);
routes.use('/vendas', rotasVendas);
routes.use('/convites', rotasConviteCadastro);
routes.use(rotasPermissoes);

export default routes;
