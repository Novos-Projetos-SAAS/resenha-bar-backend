import { EstoqueErro, registrarMovimentacao, paraMilesimos, deMilesimos } from './estoque.service.js';
import { calcularConsumo } from './fichas.validation.js';

// Chamador bloqueia os produtos em ordem de ID antes de inserir os itens.
export async function baixarEstoqueComanda(trx, linhas, { tipo, usuario_id, referencia, origem_tipo }) {
    const ids=[...new Set(linhas.map(l=>Number(l.produto_id)))].sort((a,b)=>a-b);
    if(!ids.length)return null;
    const fichas=await trx('produtos_estoque as pe').join('itens_estoque as i','i.id','pe.item_estoque_id')
        .whereIn('pe.produto_id',ids).select('pe.produto_id','pe.item_estoque_id','pe.quantidade','i.unidade','i.ativo').orderBy('pe.item_estoque_id');
    const {consumos,itens}=calcularConsumo(fichas,linhas.map(l=>({...l,produto_id:Number(l.produto_id),quantidade:Number(l.quantidade)})));
    if(!itens.length)return null;
    const resultado=await registrarMovimentacao(trx,{tipo,usuario_id,origem_tipo,origem_referencia:String(referencia),
        chave_idempotencia:'comanda:baixa:'+origem_tipo+':'+referencia,itens});
    if(!resultado.repetida)await trx('estoque_consumos_comanda').insert(consumos.map(c=>({
        item_comanda_id:c.linha_id,item_estoque_id:c.item_estoque_id,operacao_id:resultado.operacao.id,quantidade:c.quantidade
    })));
    return resultado;
}

// Somente para itens ainda não cancelados, bloqueados pelo chamador.
export async function devolverEstoqueComanda(trx, linhas, usuarioId, motivo) {
    if(!linhas.length)return [];
    const ids=linhas.map(i=>Number(i.id)).sort((a,b)=>a-b);
    const consumos=await trx('estoque_consumos_comanda').whereIn('item_comanda_id',ids).orderBy('item_comanda_id').orderBy('item_estoque_id');
    if(!consumos.length)return []; // itens antigos ou produtos sem ficha não geraram baixa
    const estoqueIds=[...new Set(consumos.map(c=>c.item_estoque_id))].sort((a,b)=>a-b);
    // Bloquear TODOS antes de registrar estornos de operações distintas.
    const registros=await trx('itens_estoque').whereIn('id',estoqueIds).orderBy('id').forUpdate();
    if(registros.length!==estoqueIds.length||registros.some(i=>!i.ativo))throw new EstoqueErro('Reative os insumos inativos antes de devolver ao estoque.',409);
    const porLinha=new Map();
    for(const c of consumos){
        const lista=porLinha.get(c.item_comanda_id)||[];
        lista.push(c);porLinha.set(c.item_comanda_id,lista);
    }
    const resultados=[];
    for(const [linhaId,lista] of porLinha){
        const original=lista[0].operacao_id;
        if(lista.some(c=>c.operacao_id!==original))throw new EstoqueErro('Consumo original inconsistente.',409);
        resultados.push(await registrarMovimentacao(trx,{
            tipo:'ESTORNO',usuario_id:Number(usuarioId),operacao_original_id:original,
            chave_idempotencia:'comanda:estorno:item:'+linhaId,
            origem_tipo:'ITEM_COMANDA',origem_referencia:String(linhaId),motivo,
            itens:lista.map(c=>({item_estoque_id:c.item_estoque_id,quantidade:deMilesimos(paraMilesimos(c.quantidade))}))
        }));
    }
    return resultados;
}
export function validarReposicao(body={}) {
    if(body==null)body={};
    if(typeof body!=='object'||Array.isArray(body))throw new EstoqueErro('Dados de cancelamento inválidos.');
    const repor_estoque=body.repor_estoque??false;
    if(typeof repor_estoque!=='boolean')throw new EstoqueErro('Informe se houve devolução física.');
    const motivo=body.motivo==null?'':body.motivo;
    if(typeof motivo!=='string'||motivo.trim().length>2000||(repor_estoque&&!motivo.trim()))throw new EstoqueErro('Informe o motivo da devolução física.');
    return {repor_estoque,motivo:motivo.trim()||null};
}

export function exigirPermissaoReposicao(checkPermission) {
    return (req,res,next)=>{
        try {
            const reposicao=validarReposicao(req.body);
            return reposicao.repor_estoque ? checkPermission('estoque.estornar')(req,res,next) : next();
        } catch(e){next(e);}
    };
}
