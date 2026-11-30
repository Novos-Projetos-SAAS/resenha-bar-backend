import crypto from 'node:crypto';

function erroValidacao(mensagem, detalhes) {
    const error = new Error(mensagem);
    error.statusCode = 400;
    if (detalhes) error.detalhes = detalhes;
    throw error;
}

export function normalizarItensPedido(itens) {
    if (!Array.isArray(itens) || itens.length === 0) {
        erroValidacao('Adicione pelo menos um item ao pedido.');
    }
    if (itens.length > 50) {
        erroValidacao('O pedido aceita no máximo 50 itens diferentes.');
    }

    return itens.map((item, indice) => {
        const produtoId = Number(item?.produto_id);
        const quantidade = Number(item?.quantidade);
        const observacao = typeof item?.observacao === 'string' ? item.observacao.trim() : '';
        let mensagem;
        if (!Number.isInteger(produtoId) || produtoId <= 0) {
            mensagem = 'Produto inválido no pedido.';
        } else if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > 50) {
            mensagem = 'A quantidade de cada item deve estar entre 1 e 50.';
        } else if (observacao.length > 255) {
            mensagem = 'A observação deve possuir no máximo 255 caracteres.';
        }
        if (mensagem) erroValidacao(mensagem, [{ indice, produto_id: item?.produto_id ?? null, mensagem }]);
        return { produto_id: produtoId, quantidade, observacao: observacao || null };
    });
}

export function validarIdempotencyKey(chave) {
    const normalizada = typeof chave === 'string' ? chave.trim() : '';
    if (normalizada.length < 8 || normalizada.length > 80) {
        erroValidacao('Informe uma chave de idempotência válida para o pedido.');
    }
    return normalizada;
}

export function calcularRequestHash({ comanda_id, itens }) {
    return crypto.createHash('sha256').update(JSON.stringify({
        comanda_id: Number(comanda_id), itens: normalizarItensPedido(itens)
    })).digest('hex');
}
