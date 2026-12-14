import connection from "../../database/connection.js";
import lancarErro from "../../utils/error.utils.js";

import { invalidarSockets } from '../../realtime/socket-invalidation.js';

class PermissaoService {

    // 1. Lista todas as permissões cadastradas no sistema
    async listarTodas() {
        const permissoes = await connection('permissoes')
            .select('id', 'nome', 'descricao')
            .orderBy('nome', 'asc');
            
        // 🟢 Como não há coluna 'modulo', criamos dinamicamente pelo prefixo (ex: 'comandas.abrir' -> 'Comandas')
        return permissoes.map(perm => {
            const partes = perm.nome.split('.');
            const moduloBruto = partes[0] || 'Geral';
            const moduloFormatado = moduloBruto.charAt(0).toUpperCase() + moduloBruto.slice(1);
            
            return {
                ...perm,
                modulo: moduloFormatado
            };
        });
    }

    // 2. Busca as permissões de um usuário específico
    async buscarPorUsuario(usuarioId) {
        const usuarioExistente = await connection('usuarios')
            .where({ id: usuarioId })
            .first();

        if (!usuarioExistente) {
            lancarErro('Usuário não encontrado.', 404);
        }

        // 🟢 Usando o nome correto da tabela pivô: permissoes_usuarios
        const permissoes = await connection('permissoes_usuarios as pu')
            .join('permissoes as p', 'pu.permissao_id', 'p.id')
            .where('pu.usuario_id', usuarioId)
            .select('p.id', 'p.nome', 'p.descricao');

        return permissoes.map(perm => {
            const partes = perm.nome.split('.');
            const moduloBruto = partes[0] || 'Geral';
            const moduloFormatado = moduloBruto.charAt(0).toUpperCase() + moduloBruto.slice(1);
            
            return {
                ...perm,
                modulo: moduloFormatado
            };
        });
    }

    // 3. Sincroniza (substitui) as permissões do usuário na transação
    async sincronizar({ usuarioId, permissoesArray, adminId }, contextoReq) {
        const usuarioExistente = await connection('usuarios')
            .where({ id: usuarioId })
            .first();

        if (!usuarioExistente) {
            lancarErro('Usuário não encontrado.', 404);
        }

        const trx = await connection.transaction();

        try {
            // 1. Limpa todas as permissões atuais na tabela permissoes_usuarios
            await trx('permissoes_usuarios')
                .where({ usuario_id: usuarioId })
                .del();

            // 2. Se enviou permissões novas, busca os IDs no banco e insere
            if (permissoesArray && permissoesArray.length > 0) {
                const permissoesBanco = await trx('permissoes')
                    .whereIn('nome', permissoesArray)
                    .select('id', 'nome');

                const insercoes = permissoesBanco.map(perm => ({
                    usuario_id: Number(usuarioId),
                    permissao_id: perm.id
                }));

                if (insercoes.length > 0) {
                    await trx('permissoes_usuarios').insert(insercoes);
                }
            }

            // 3. Salva o Log de Auditoria na mesma transação
            await trx('logs').insert({
                tipo: 'SISTEMA',
                usuario_id: adminId,
                metodo: contextoReq?.metodo || 'PUT',
                endpoint: contextoReq?.endpoint || `/usuarios/${usuarioId}/permissoes`,
                acao: 'PERMISSOES.SINCRONIZAR',
                descricao: `Administrador alterou as permissões do usuário #${usuarioExistente.id} (${usuarioExistente.nome}).`,
                payload: JSON.stringify({
                    usuario_alvo_id: usuarioId,
                    permissoes_concedidas: permissoesArray,
                    ip: contextoReq?.ip,
                    user_agent: contextoReq?.userAgent
                })
            });

            await trx.commit();
            invalidarSockets({ usuarioId });

            // Retorna a lista atualizada
            return await this.buscarPorUsuario(usuarioId);

        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }
}

export default new PermissaoService();