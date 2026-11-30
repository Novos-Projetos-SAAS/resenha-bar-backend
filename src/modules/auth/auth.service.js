// import jwt from "jsonwebtoken";

// import connection from "../../database/connection.js";

// import { hashPassword, comparePassword } from "../../utils/password.utils.js";
// import lancarErro from "../../utils/error.utils.js";

// class AuthService {
//     async login({ email, senha }, contextoReq) {
//         // Verifica se o usuário existe
//         const usuario = await connection('usuarios')
//             .where({
//                 email: email.toLowerCase().trim(),
//                 ativo: true
//             })
//             .first();

//         if (!usuario) {
//             lancarErro('Email ou senha incorretos', 401);
//         }

//         const senhaValida = await comparePassword(senha, usuario.senha_hash);
//         if (!senhaValida) {
//             lancarErro('Email ou senha incorretos', 401);
//         }

//         const payload = {
//             id: usuario.id,
//             cargo_id: usuario.cargo_id,
//         }

//         const token = jwt.sign(
//             payload,
//             process.env.JWT_SECRET,
//             { expiresIn: process.env.JWT_EXPIRES_IN }
//         );

//         // 4. Salva o Log de Login usando a maletinha de contexto
//         await connection('logs').insert({
//             tipo: 'SISTEMA',
//             usuario_id: usuario.id,
//             metodo: contextoReq.reqMethod,
//             endpoint: contextoReq.reqUrl,
//             acao: 'AUTH.LOGIN',
//             descricao: `Usuário logou no sistema.`,
//             payload: JSON.stringify({
//                 ip: contextoReq.ip,
//                 user_agent: contextoReq.userAgent
//             })
//         }).catch(err => console.error('Erro ao salvar log de login:', err.message));

//         delete usuario.senha_hash; // Nunca devolve a senha pro frontend

//         return { token, usuario };
//     }

//     async getMe(usuarioId) {
//         const usuario = await connection('usuarios')
//             .where({ id: usuarioId, ativo: true })
//             .select('id', 'nome', 'email', 'cargo_id', 'ativo') // Seleciona apenas o necessário
//             .first();

//         if (!usuario) {
//             lancarErro('Usuário não encontrado', 404);
//         }

//         return usuario;
//     }
// }

// export default new AuthService();

import jwt from "jsonwebtoken";
import connection from "../../database/connection.js";
import { hashPassword, comparePassword } from "../../utils/password.utils.js";
import lancarErro from "../../utils/error.utils.js";

class AuthService {
    // 🟢 MÉTODO AUXILIAR: Busca e anexa o array ['usuarios.listar', ...] no objeto do usuário
    async anexarPermissoes(usuario) {
        if (!usuario || !usuario.id) return usuario;

        const permissoesBanco = await connection('permissoes_usuarios as pu')
            .join('permissoes as p', 'pu.permissao_id', 'p.id')
            .where('pu.usuario_id', usuario.id)
            .select('p.nome');

        // Transforma de [{ nome: 'usuarios.listar' }] para ['usuarios.listar']
        usuario.permissoes = permissoesBanco.map(p => p.nome);
        return usuario;
    }

    async login({ email, senha }, contextoReq) {
        // Verifica se o usuário existe
        const usuario = await connection('usuarios')
            .where({
                email: email.toLowerCase().trim(),
                ativo: true
            })
            .first();

        if (!usuario) {
            lancarErro('Email ou senha incorretos', 401);
        }

        const senhaValida = await comparePassword(senha, usuario.senha_hash);
        if (!senhaValida) {
            lancarErro('Email ou senha incorretos', 401);
        }

        const payload = {
            id: usuario.id,
            cargo_id: usuario.cargo_id,
        }

        const token = jwt.sign(
            payload,
            process.env.JWT_SECRET,
            { expiresIn: process.env.JWT_EXPIRES_IN }
        );

        // Salva o Log de Login usando a maletinha de contexto
        await connection('logs').insert({
            tipo: 'SISTEMA',
            usuario_id: usuario.id,
            metodo: contextoReq.reqMethod,
            endpoint: contextoReq.reqUrl,
            acao: 'AUTH.LOGIN',
            descricao: `Usuário logou no sistema.`,
            payload: JSON.stringify({
                ip: contextoReq.ip,
                user_agent: contextoReq.userAgent
            })
        }).catch(err => console.error('Erro ao salvar log de login:', err.message));

        delete usuario.senha_hash; // Nunca devolve a senha pro frontend

        // 🟢 ANEXA AS PERMISSÕES AO USUÁRIO ANTES DE DEVOLVER PARA O FRONTEND
        await this.anexarPermissoes(usuario);

        return { token, usuario };
    }

    async registrarLogout(usuarioId, contexto) {
        if (!usuarioId) return;

        try {
            await connection('logs').insert({
                tipo: 'SISTEMA',
                usuario_id: usuarioId,
                metodo: contexto.reqMethod,
                endpoint: contexto.reqUrl,
                acao: 'AUTH.LOGOUT',
                descricao: 'Usuário encerrou a sessão.',
                payload: JSON.stringify({
                    ip: contexto.ip,
                    user_agent: contexto.userAgent
                })
            });
        } catch (error) {
            // O catch silenciado garante que uma falha na tabela de logs 
            // nunca impeça o usuário de conseguir fazer o logout
            console.warn('⚠️ Falha ao registrar log de auditoria no logout:', error.message);
        }
    }

    async getMe(usuarioId) {
        const usuario = await connection('usuarios')
            .where({ id: usuarioId, ativo: true })
            .select('id', 'nome', 'email', 'cargo_id', 'ativo') // Seleciona apenas o necessário
            .first();

        if (!usuario) {
            lancarErro('Usuário não encontrado', 404);
        }

        // 🟢 ANEXA AS PERMISSÕES AO USUÁRIO AO ATUALIZAR A SESSÃO / F5
        await this.anexarPermissoes(usuario);

        return usuario;
    }
}

export default new AuthService();