// import connection from "../database/connection.js";

// export default function checkPermission(permissaoRequerida) {
//     return async (req, res, next) => {
//         try {
//             const usuarioId = req.usuario?.id;
//             const cargoId = req.usuario?.cargo_id;

//             // 👑 1. VERIFICAÇÃO DINÂMICA DE ADMIN (Passe Livre Global)
//             if (cargoId) {
//                 // Busca o nome do cargo na tabela 'cargos' (ou 'niveis_acesso', ajuste se necessário)
//                 const cargo = await connection('cargos')
//                     .select('nome')
//                     .where('id', cargoId)
//                     .first();

//                 // Se o cargo existir e for admin, libera a requisição imediatamente
//                 if (cargo && (cargo.nome.toLowerCase() === 'admin' || cargo.nome.toLowerCase() === 'administrador')) {
//                     return next();
//                 }
//             }

//             // 🔐 2. VERIFICAÇÃO DE PERMISSÃO ESPECÍFICA (Para gerentes, garçons, caixas, etc.)
//             const temPermissao = await connection('permissoes_usuarios')
//                 .join('permissoes', 'permissoes_usuarios.permissao_id', '=', 'permissoes.id')
//                 .where('permissoes_usuarios.usuario_id', usuarioId)
//                 .andWhere('permissoes.nome', permissaoRequerida)
//                 .first();

//             if (!temPermissao) {
//                 return res.status(403).json({
//                     status: 'fail',
//                     message: 'Acesso negado. Você não possui autorização para realizar esta ação. Entre em contato com o administrador.'
//                 });
//             }

//             // Tem a permissão exata, segue para o Controller!
//             return next();

//         } catch (error) {
//             // Repassa qualquer falha de banco de dados para o errorHandler blindado
//             next(error);
//         }
//     }
// }

import connection from "../database/connection.js";

export default function checkPermission(permissaoRequerida) {
    return async (req, res, next) => {
        try {
            const usuario = req.usuario;

            // 🛑 1. FAST-FAIL: Se não houver usuário ou ID na requisição, barra imediatamente!
            // Evita erros SQL de tentar buscar '.where("usuario_id", undefined)'
            if (!usuario || !usuario.id) {
                return res.status(401).json({
                    status: 'fail',
                    message: 'Usuário não autenticado.'
                });
            }

            const cargoId = Number(usuario.cargo_id);
            // Tenta pegar o nome do cargo caso você já tenha inserido no payload do JWT
            const cargoNome = usuario.cargo_nome || usuario.cargo || '';

            // 👑 2. FAST PATH (MEMÓRIA): Verificação de Admin com zero latência!
            // Se o ID for 1 (padrão de sistemas) OU se o token já trouxe o nome 'admin', libera sem ir ao banco!
            if (
                cargoId === 1 || 
                cargoNome.toLowerCase() === 'admin' || 
                cargoNome.toLowerCase() === 'administrador'
            ) {
                return next();
            }

            // 🔍 3. FALLBACK (BANCO): Se não identificamos pela memória, checa na tabela 'cargos'
            // Roda apenas para usuários que não têm cargo_id = 1 e não têm o nome do cargo no token
            if (cargoId && !cargoNome) {
                const cargo = await connection('cargos')
                    .select('nome')
                    .where('id', cargoId)
                    .first();

                if (cargo && (cargo.nome.toLowerCase() === 'admin' || cargo.nome.toLowerCase() === 'administrador')) {
                    return next();
                }
            }

            // 🔐 4. VERIFICAÇÃO DE PERMISSÃO ESPECÍFICA (Para gerentes, caixas, garçons, etc.)
            const temPermissao = await connection('permissoes_usuarios')
                .join('permissoes', 'permissoes_usuarios.permissao_id', '=', 'permissoes.id')
                .where({
                    'permissoes_usuarios.usuario_id': usuario.id,
                    'permissoes.nome': permissaoRequerida
                })
                .first();

            if (!temPermissao) {
                return res.status(403).json({
                    status: 'fail',
                    message: 'Acesso negado. Você não possui autorização para realizar esta ação. Entre em contato com o administrador.'
                });
            }

            // Tem a permissão exata, segue para o Controller!
            return next();

        } catch (error) {
            // Repassa qualquer falha para o errorHandler global da aplicação
            next(error);
        }
    };
}