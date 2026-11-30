import { Router } from 'express';
import mesasController from './mesas.controller.js';
import verificarToken from '../../middlewares/auth.middleware.js';
import checkPermission from '../../middlewares/checkPermission.js';

const rotasMesas = Router();

// Todas as rotas administrativas de mesas exigem uma sessão válida.
rotasMesas.use(verificarToken);

// A visualização é liberada somente para usuários com mesas.listar.
rotasMesas.get('/', checkPermission('mesas.listar'), mesasController.listar);
rotasMesas.get('/:id/qrcode', checkPermission('mesas.listar'), mesasController.obterQrCode);
rotasMesas.get('/:id', checkPermission('mesas.listar'), mesasController.buscarPorId);

// Cadastro e alteração de dados operacionais usam permissões específicas.
rotasMesas.post('/', checkPermission('mesas.criar'), mesasController.criar);
rotasMesas.patch('/:id', checkPermission('mesas.editar'), mesasController.editar);
rotasMesas.patch('/:id/cliente', checkPermission('mesas.editar'), mesasController.atualizarCliente);
rotasMesas.patch('/:id/zerar-cronometro', checkPermission('mesas.editar'), mesasController.zerarCronometro);

// Alterações de disponibilidade e status ficam protegidas por mesas.status.
rotasMesas.patch('/:id/status', checkPermission('mesas.status'), mesasController.alterarStatus);
rotasMesas.patch('/:id/inativar', checkPermission('mesas.status'), mesasController.inativar);
rotasMesas.patch('/:id/reativar', checkPermission('mesas.status'), mesasController.reativar);

export default rotasMesas;
