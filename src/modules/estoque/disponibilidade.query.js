// A query externa deve usar o alias p para produtos.
// Sem ficha: disponível; qualquer ingrediente insuficiente: indisponível.
export function filtrarDisponiveisEstoque(query) {
    return query.whereNotExists(function () {
        this.select('pe.produto_id').from('produtos_estoque as pe')
            .join('itens_estoque as i','i.id','pe.item_estoque_id')
            .whereRaw('pe.produto_id = p.id')
            .where(b=>b.where('i.ativo',false).orWhereRaw('i.saldo < pe.quantidade'));
    });
}
