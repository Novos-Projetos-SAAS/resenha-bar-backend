import connection from '../../database/connection.js';
import { EstoqueErro } from './estoque.service.js';
import { validarId, validarFiltros } from './mercadorias.validation.js';
import { validarEmbalagem, validarFicha, quantidadePositiva, calcularDisponibilidade, calcularConsumo } from './fichas.validation.js';

async function log(trx, usuario_id, acao, id) {
    await trx('logs').insert({usuario_id,tipo:'ACAO',acao,descricao:'Registro #'+id});
}
async function item(db,id,lock=false) {
    const q=db('itens_estoque').where({id});
    if(lock)q.forUpdate();
    const i=await q.first();
    if(!i)throw new EstoqueErro('Mercadoria não encontrada.',404);
    return i;
}
export async function listarEmbalagens(valor) {
    const id=validarId(valor);
    await item(connection,id);
    return connection('estoque_embalagens').where({item_estoque_id:id}).orderBy('nome');
}
export async function criarEmbalagem(valor,body,usuario) {
    const id=validarId(valor);
    try {
        return await connection.transaction(async trx=>{
            const i=await item(trx,id,true);
            if(!i.ativo)throw new EstoqueErro('Mercadoria inativa.',409);
            const dados=validarEmbalagem(body,i.unidade);
            const [e]=await trx('estoque_embalagens').insert({...dados,item_estoque_id:id}).returning('*');
            await log(trx,usuario,'ESTOQUE.CRIAR_EMBALAGEM',e.id);
            return e;
        });
    } catch(e){if(e.code==='23505')throw new EstoqueErro('Já existe embalagem com este nome.',409);throw e;}
}
export async function statusEmbalagem(valor,ativo,usuario) {
    const id=validarId(valor);
    if(typeof ativo!=='boolean')throw new EstoqueErro('Status inválido.');
    return connection.transaction(async trx=>{
        const e=await trx('estoque_embalagens').where({id}).first();
        if(!e)throw new EstoqueErro('Embalagem não encontrada.',404);
        const i=await item(trx,e.item_estoque_id,true);
        if(ativo&&!i.ativo)throw new EstoqueErro('Mercadoria inativa.',409);
        const [atual]=await trx('estoque_embalagens').where({id}).update({ativo}).returning('*');
        await log(trx,usuario,'ESTOQUE.STATUS_EMBALAGEM',id);
        return atual;
    });
}
function consultaFichas(db,ids) {
    return db('produtos_estoque as pe').join('itens_estoque as i','i.id','pe.item_estoque_id')
        .whereIn('pe.produto_id',ids).select('pe.produto_id','pe.item_estoque_id','pe.quantidade','i.nome','i.unidade','i.saldo','i.ativo').orderBy('pe.item_estoque_id');
}
async function produto(db,id,lock=false) {
    const q=db('produtos').where({id}).whereNull('deletado_em');
    if(lock)q.forUpdate();
    const p=await q.first();
    if(!p)throw new EstoqueErro('Produto não encontrado.',404);
    return p;
}
export async function obterFicha(valor) {
    const id=validarId(valor);
    const p=await produto(connection,id);
    const itens=await consultaFichas(connection,[id]);
    return {produto:{id:p.id,nome:p.nome,ativo:p.ativo},itens,controlado:itens.length>0,disponibilidade:calcularDisponibilidade(itens)};
}
export async function listarProdutosFichas(query) {
    const f=validarFiltros(query);
    const q=connection('produtos').whereNull('deletado_em');
    if(f.termo)q.whereILike('nome','%'+f.termo+'%');
    if(f.ativo)q.where('ativo',f.ativo==='true');
    const [produtos,contagem]=await Promise.all([q.clone().select('id','nome','ativo').orderBy('nome').orderBy('id').limit(f.limite).offset((f.pagina-1)*f.limite),q.clone().count({total:'id'}).first()]);
    const fichas=produtos.length?await consultaFichas(connection,produtos.map(p=>p.id)):[];
    const total=Number(contagem.total);
    return {produtos:produtos.map(p=>{const itens=fichas.filter(i=>i.produto_id===p.id);return {...p,controlado:itens.length>0,disponibilidade:calcularDisponibilidade(itens)};}),paginacao:{pagina_atual:f.pagina,total_registros:total,total_paginas:Math.max(1,Math.ceil(total/f.limite)),limite_por_pagina:f.limite}};
}
export async function salvarFicha(valor,body,usuario) {
    const id=validarId(valor), dados=validarFicha(body);
    return connection.transaction(async trx=>{
        await produto(trx,id,true);
        const antigas=await trx('produtos_estoque').where({produto_id:id});
        const ids=[...new Set([...antigas,...dados].map(i=>i.item_estoque_id))].sort((a,b)=>a-b);
        const registros=ids.length?await trx('itens_estoque').whereIn('id',ids).orderBy('id').forUpdate():[];
        const mapa=new Map(registros.map(i=>[i.id,i]));
        for(const d of dados){
            const i=mapa.get(d.item_estoque_id);
            if(!i?.ativo)throw new EstoqueErro('Mercadoria inexistente ou inativa.',409);
            quantidadePositiva(d.quantidade,i.unidade);
        }
        await trx('produtos_estoque').where({produto_id:id}).del();
        if(dados.length)await trx('produtos_estoque').insert(dados.map(d=>({...d,produto_id:id})));
        await log(trx,usuario,'ESTOQUE.SALVAR_FICHA',id);
        const itens=await consultaFichas(trx,[id]);
        return {itens,controlado:itens.length>0,disponibilidade:calcularDisponibilidade(itens)};
    });
}
// Para integração futura: usar a mesma transação da venda. Bloqueia produtos antes de ler fichas.
export async function prepararConsumoVenda(trx,linhas) {
    const ids=[...new Set(linhas.map(l=>validarId(l.produto_id)))].sort((a,b)=>a-b);
    if(!ids.length)return {consumos:[],itens:[]};
    const produtos=await trx('produtos').whereIn('id',ids).whereNull('deletado_em').orderBy('id').forUpdate();
    if(produtos.length!==ids.length)throw new EstoqueErro('Produto não encontrado.',404);
    const fichas=await consultaFichas(trx,ids);
    return calcularConsumo(fichas,linhas);
}
