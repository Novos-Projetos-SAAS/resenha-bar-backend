import crypto from 'crypto';
import QRCode from 'qrcode';
import connection from '../../database/connection.js';
import lancarErro from '../../utils/error.utils.js';
import { hashPassword } from '../../utils/password.utils.js';

class ConviteService {
    async gerarConvite({ cargo_id, adminId }, contextoReq) {
        if (!cargo_id) {
            lancarErro('O cargo do novo funcionário é obrigatório.', 400);
        }

        const cargoExistente = await connection('cargos')
            .where({ id: cargo_id })
            .first();

        if (!cargoExistente) {
            lancarErro('O cargo informado não existe no sistema', 404);
        }

        const frontendUrl = String(process.env.FRONTEND_URL || '').trim().replace(/\/+$/, '');

        if (!frontendUrl) {
            lancarErro('A variável FRONTEND_URL não está configurada no servidor.', 500);
        }

        const token = crypto.randomUUID();
        const expiraEm = new Date();
        expiraEm.setHours(expiraEm.getHours() + 2);

        const linkCadastro = `${frontendUrl}/cadastro-restrito?token=${token}`;

        const imagemQrCode = await QRCode.toDataURL(linkCadastro, {
            width: 300,
            margin: 2,
            color: {
                dark: '#18181b',
                light: '#ffffff'
            }
        });

        const trx = await connection.transaction();

        try {
            await trx('convites_cadastro').insert({
                token,
                cargo_id,
                criado_por: adminId,
                expira_em: expiraEm,
                usado: false
            });

            await trx('logs').insert({
                tipo: 'SISTEMA',
                usuario_id: adminId,
                metodo: contextoReq.metodo,
                endpoint: contextoReq.endpoint,
                acao: 'CONVITES.GERAR',
                descricao: `Administrador gerou um convite de cadastro para o cargo: ${cargoExistente.nome}.`,
                payload: JSON.stringify({
                    cargo_id,
                    token_gerado: token,
                    ip: contextoReq.ip,
                    user_agent: contextoReq.userAgent
                })
            });

            await trx.commit();

            return {
                token,
                linkCadastro,
                expira_em: expiraEm,
                cargo_nome: cargoExistente.nome,
                imagem_qrcode: imagemQrCode
            };
        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }

    async consumirConvite({ nome, email, senha, token_convite }, contextoReq) {
        if (!nome || !email || !senha || !token_convite) {
            lancarErro('Todos os campos (nome, email, senha, token) são obrigatórios.', 400);
        }

        const emailTratado = email.trim().toLowerCase();

        const convite = await connection('convites_cadastro')
            .where({ token: token_convite })
            .first();

        if (!convite) {
            lancarErro('Convite inválido ou inexistente', 404);
        }

        if (convite.usado) {
            lancarErro('Este convite já foi usado.', 400);
        }

        if (new Date() > new Date(convite.expira_em)) {
            lancarErro('Este convite expirou. Solicite um novo link ao administrador.', 403);
        }

        const usuarioExistente = await connection('usuarios')
            .where({ email: emailTratado })
            .first();

        if (usuarioExistente) {
            lancarErro('Este e-mail já está cadastrado no sistema.', 409);
        }

        const senhaHash = await hashPassword(senha);
        const trx = await connection.transaction();

        try {
            const [novoUsuario] = await trx('usuarios').insert({
                nome,
                email: emailTratado,
                senha_hash: senhaHash,
                cargo_id: convite.cargo_id,
                ativo: true
            }).returning(['id', 'nome', 'email']);

            await trx('convites_cadastro')
                .where({ id: convite.id })
                .update({
                    usado: true,
                    usuario_criado_id: novoUsuario.id,
                    atualizado_em: trx.fn.now()
                });

            await trx('logs').insert({
                tipo: 'SISTEMA',
                usuario_id: novoUsuario.id,
                metodo: contextoReq.reqMethod,
                endpoint: contextoReq.reqUrl,
                acao: 'AUTH.CADASTRO_CONVITE',
                descricao: 'Novo usuário criado através de convite.',
                payload: JSON.stringify({
                    convite_id: convite.id,
                    cargo_id: convite.cargo_id,
                    ip: contextoReq.ip,
                    user_agent: contextoReq.userAgent
                })
            });

            await trx.commit();
            return novoUsuario;
        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }
}

export default new ConviteService();
