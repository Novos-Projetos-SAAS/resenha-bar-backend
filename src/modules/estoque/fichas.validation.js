import { EstoqueErro, paraMilesimos, deMilesimos } from './estoque.service.js';
import { validarId, texto } from './mercadorias.validation.js';

function campos(body, permitidos) {
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k => !permitidos.includes(k))) throw new EstoqueErro('Dados inválidos.');
}
export function quantidadePositiva(valor, unidade) {
    const n = paraMilesimos(valor);
    if (n <= 0n || (unidade === 'UN' && n % 1000n !== 0n)) throw new EstoqueErro('Quantidade deve ser positiva e compatível com a unidade.');
    return deMilesimos(n);
}
export function validarEmbalagem(body, unidade) {
    campos(body, ['nome','fator']);
    return { nome: texto(body.nome,100,'o nome da embalagem',true), fator: quantidadePositiva(body.fator,unidade) };
}
export function validarFicha(body) {
    campos(body,['itens']);
    if (!Array.isArray(body.itens) || body.itens.length > 100) throw new EstoqueErro('Informe até 100 ingredientes.');
    const ids = new Set();
    return body.itens.map(i => {
        campos(i,['item_estoque_id','quantidade']);
        const id = validarId(i.item_estoque_id);
        if (ids.has(id)) throw new EstoqueErro('Mercadoria duplicada na ficha técnica.');
        ids.add(id);
        return { item_estoque_id:id, quantidade:quantidadePositiva(i.quantidade) };
    }).sort((a,b)=>a.item_estoque_id-b.item_estoque_id);
}
// null = produto sem controle; zero = indisponível. BigInt evita erros de arredondamento.
export function calcularDisponibilidade(itens) {
    if (!itens.length) return null;
    let minimo = null;
    for (const i of itens) {
        const consumo = paraMilesimos(i.quantidade);
        if (!i.ativo || consumo <= 0n) return 0;
        const saldo = paraMilesimos(i.saldo);
        const disponivel = saldo > 0n ? saldo / consumo : 0n;
        if (minimo === null || disponivel < minimo) minimo = disponivel;
    }
    return Number(minimo);
}
export function calcularConsumo(fichas, linhas) {
    const porProduto = new Map();
    for (const f of fichas) {
        const lista = porProduto.get(f.produto_id) || [];
        lista.push(f); porProduto.set(f.produto_id,lista);
    }
    const totais = new Map();
    const consumos = [];
    for (const l of linhas) {
        const produto = validarId(l.produto_id);
        if (!Number.isSafeInteger(l.quantidade) || l.quantidade < 1) throw new EstoqueErro('Quantidade de venda inválida.');
        for (const f of porProduto.get(produto) || []) {
            if (!f.ativo) throw new EstoqueErro('Mercadoria inativa vinculada à ficha.',409);
            const n = paraMilesimos(quantidadePositiva(f.quantidade,f.unidade)) * BigInt(l.quantidade);
            const id = f.item_estoque_id;
            totais.set(id,(totais.get(id)||0n)+n);
            consumos.push({ linha_id:l.id ?? null, produto_id:produto,item_estoque_id:id,quantidade:deMilesimos(n) });
        }
    }
    return { consumos, itens:[...totais].sort(([a],[b])=>a-b).map(([item_estoque_id,n])=>({item_estoque_id,quantidade:deMilesimos(-n)})) };
}
