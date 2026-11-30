import { filtrarDisponiveisEstoque } from '../estoque/disponibilidade.query.js';
import connection from '../../database/connection.js';
import lancarErro from '../../utils/error.utils.js';
import statusLojaService from '../status-loja/status-loja.service.js';

/**
 * Leitura pública do cardápio.
 * Somente produtos e categorias ativos são enviados ao cliente.
 */
class CardapioService {
    async listarPorMesa(qrToken) {
        const mesa = await connection('mesas')
            .select('id', 'numero', 'status')
            .where({ qr_token: qrToken })
            .whereNull('deletado_em')
            .first();

        if (!mesa) {
            lancarErro('Mesa não encontrada ou indisponível.', 404);
        }

        const [loja, produtos] = await Promise.all([
            // Reutiliza a mesma fonte de verdade usada pelo middleware de bloqueio.
            statusLojaService.buscarPublico(),
            connection('produtos as p')
                .join('categorias_produtos as c', 'p.categoria_produtos_id', 'c.id')
                .select(
                    'p.id',
                    'p.nome',
                    'p.descricao',
                    'p.preco',
                    'c.id as categoria_id',
                    'c.nome as categoria_nome',
                    'c.descricao as categoria_descricao'
                )
                .where('p.ativo', true)
                .where('c.ativo', true)
                .whereNull('p.deletado_em')
                .whereNull('c.deletado_em')
                .modify(filtrarDisponiveisEstoque)
                .orderBy('c.nome', 'asc')
                .orderBy('p.nome', 'asc')
        ]);

        // Agrupa os produtos para o frontend renderizar cada seção do cardápio.
        const categoriasMap = new Map();

        for (const produto of produtos) {
            if (!categoriasMap.has(produto.categoria_id)) {
                categoriasMap.set(produto.categoria_id, {
                    id: produto.categoria_id,
                    nome: produto.categoria_nome,
                    descricao: produto.categoria_descricao,
                    produtos: []
                });
            }

            categoriasMap.get(produto.categoria_id).produtos.push({
                id: produto.id,
                nome: produto.nome,
                descricao: produto.descricao,
                preco: produto.preco
            });
        }

        return {
            mesa,
            loja,
            categorias: [...categoriasMap.values()]
        };
    }
}

export default new CardapioService();
