import { EstoqueErro, registrarMovimentacao, paraMilesimos, deMilesimos } from './estoque.service.js';
import { calcularConsumo } from './fichas.validation.js';

// Produtos bloqueados pelo fluxo de venda antes da leitura de ficha.
export async function baixarEstoqueVenda(trx,venda,linhas,usuarioId) {
    const ids=[...new Set(linhas.map(i=>Number(i.produto_id)))].sort((a,b)=>a-b);
    if(!ids.length)return null;
    const fichas=await trx('produtos_estoque as pe').join('itens_estoque as i','i.id','pe.item_estoque_id')
        .whereIn('pe.produto_id',ids).select('pe.produto_id','pe.item_estoque_id','pe.quantidade','i.unidade','i.ativo').orderBy('pe.item_estoque_id');
    const {consumos,itens}=calcularConsumo(fichas,linhas.map(i=>({...i,produto_id:Number(i.produto_id),quantidade:Number(i.quantidade)})));
    if(!itens.length)return null;
    const r=await registrarMovimentacao(trx,{tipo:'VENDA_RAPIDA',usuario_id:usuarioId,
        origem_tipo:'VENDA',origem_referencia:String(venda.id),chave_idempotencia:'venda:baixa:'+venda.id,itens});
    if(!r.repetida)await trx('estoque_consumos_venda').insert(consumos.map(c=>({
        venda_item_id:c.linha_id,item_estoque_id:c.item_estoque_id,operacao_id:r.operacao.id,quantidade:c.quantidade
    })));
    return r;
}
export function agruparDevolucaoVenda(consumos) {
    if(!consumos.length)return null;
    const original=consumos[0].operacao_id;
    const totais=new Map();
    for(const c of consumos){
        const n=paraMilesimos(c.quantidade);
        if(c.operacao_id!==original||n<=0n)throw new EstoqueErro('Consumo original inconsistente.',409);
        totais.set(c.item_estoque_id,(totais.get(c.item_estoque_id)||0n)+n);
    }
    return {operacao_original_id:original,itens:[...totais].sort(([a],[b])=>a-b).map(([item_estoque_id,n])=>({item_estoque_id,quantidade:deMilesimos(n)}))};
}
export async function devolverEstoqueVenda(trx,venda,usuarioId,motivo) {
    const consumos=await trx('estoque_consumos_venda as c').join('vendas_itens as vi','vi.id','c.venda_item_id')
        .where('vi.venda_id',venda.id).select('c.operacao_id','c.item_estoque_id','c.quantidade');
    const dados=agruparDevolucaoVenda(consumos);
    if(!dados)return null;
    return registrarMovimentacao(trx,{...dados,tipo:'ESTORNO',usuario_id:usuarioId,motivo,
        origem_tipo:'VENDA',origem_referencia:String(venda.id),chave_idempotencia:'venda:estorno:'+venda.id});
}
