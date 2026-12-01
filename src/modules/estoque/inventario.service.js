import connection from '../../database/connection.js';
import { EstoqueErro, registrarMovimentacao } from './estoque.service.js';
import { validarId, validarFiltros } from './mercadorias.validation.js';
import { validarCriacao, validarLancamento, validarEncerramento, validarRevisao, validarContagem, referenciaMudou, calcularAjustes } from './inventario.validation.js';

const T='estoque_inventarios', L='estoque_inventarios_itens';
async function saldos(db,ids,bloquear=false) {
    const q=db('itens_estoque').whereIn('id',ids).orderBy('id');
    if(bloquear)q.forUpdate();
    const itens=await q;
    // Consultar depois dos bloqueios: detecta inclusive entrada seguida de saída de igual quantidade.
    const movimentos=await db('estoque_movimentacoes').whereIn('item_estoque_id',ids)
        .groupBy('item_estoque_id').select('item_estoque_id').max('id as movimento_id');
    const mapa=new Map(movimentos.map(m=>[m.item_estoque_id,m.movimento_id]));
    return itens.map(i=>({...i,movimento_id:mapa.get(i.id)??null}));
}
async function obter(db,id,bloquear=false) {
    const q=db(T).where({id});
    if(bloquear)q.forUpdate();
    const inventario=await q.first();
    if(!inventario)throw new EstoqueErro('Inventário não encontrado.',404);
    return inventario;
}
async function linhas(db,id) {
    return db(L).where({inventario_id:id}).orderBy('item_estoque_id');
}
function conferirVersao(inv,versao) {
    if(inv.status!=='ABERTO')throw new EstoqueErro('Inventário encerrado.',409);
    if(inv.versao!==versao)throw new EstoqueErro('Inventário alterado por outro operador. Recarregue antes de continuar.',409);
}
async function detalhe(db,id) {
    const inventario=await obter(db,id);
    const itens=await linhas(db,id);
    const atuais=inventario.status==='ABERTO'?await saldos(db,itens.map(i=>i.item_estoque_id)):[];
    const mapa=new Map(atuais.map(i=>[i.id,i]));
    const {chave,...dados}=inventario;
    return {inventario:dados,itens:itens.map(i=>({
        ...i,referencia_desatualizada:inventario.status==='ABERTO'&&referenciaMudou(i,mapa.get(i.item_estoque_id)),
        saldo_atual:mapa.get(i.item_estoque_id)?.saldo??null,
        ativo:mapa.get(i.item_estoque_id)?.ativo??null
    }))};
}
async function log(trx,usuario_id,acao,id) {
    await trx('logs').insert({usuario_id,tipo:'ACAO',acao,descricao:'Inventário #'+id});
}
export async function listarInventarios(query) {
    const {pagina,limite}=validarFiltros({pagina:query.pagina,limite:query.limite});
    const status=query.status??'';
    if(!['','ABERTO','FINALIZADO','CANCELADO'].includes(status))throw new EstoqueErro('Status inválido.');
    const q=connection(T+' as inv');
    if(status)q.where('inv.status',status);
    const [registros,contagem]=await Promise.all([
        q.clone().leftJoin('usuarios as u','inv.usuario_id','u.id')
            .select('inv.id','inv.status','inv.versao','inv.observacao','inv.criado_em','inv.encerrado_em','inv.operacao_id','u.nome as usuario_nome')
            .orderBy('inv.id','desc').limit(limite).offset((pagina-1)*limite),
        q.clone().count({total:'inv.id'}).first()
    ]);
    const total=Number(contagem.total);
    return {inventarios:registros,paginacao:{pagina_atual:pagina,limite_por_pagina:limite,total_registros:total,total_paginas:Math.max(1,Math.ceil(total/limite))}};
}
export const obterInventario=valor=>detalhe(connection,validarId(valor));
export async function criarInventario(body,usuario) {
    const usuario_id=validarId(usuario), {chave,ids,observacao}=validarCriacao(body);
    return connection.transaction(async trx=>{
        await trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?,0))',['inventario:'+usuario_id+':'+chave]);
        const existente=await trx(T).where({usuario_id,chave}).first();
        if(existente){
            const anteriores=await linhas(trx,existente.id);
            if(existente.observacao!==observacao||JSON.stringify(anteriores.map(i=>i.item_estoque_id))!==JSON.stringify(ids))throw new EstoqueErro('Chave já utilizada para outro inventário.',409);
            return detalhe(trx,existente.id);
        }
        const atuais=await saldos(trx,ids,true);
        if(atuais.length!==ids.length||atuais.some(i=>!i.ativo))throw new EstoqueErro('Selecione somente mercadorias ativas.',409);
        const [inv]=await trx(T).insert({usuario_id,chave,observacao}).returning('*');
        await trx(L).insert(atuais.map(i=>({inventario_id:inv.id,item_estoque_id:i.id,nome_snapshot:i.nome,unidade_snapshot:i.unidade,saldo_referencia:i.saldo,movimento_referencia_id:i.movimento_id})));
        await log(trx,usuario_id,'ESTOQUE.INVENTARIO_CRIAR',inv.id);
        return detalhe(trx,inv.id);
    });
}
export async function salvarContagens(valor,body,usuario) {
    const id=validarId(valor),usuarioId=validarId(usuario),dados=validarLancamento(body);
    return connection.transaction(async trx=>{
        const inv=await obter(trx,id,true);conferirVersao(inv,dados.versao);
        const registros=await linhas(trx,id),mapa=new Map(registros.map(i=>[i.item_estoque_id,i]));
        const atuais=await saldos(trx,dados.itens.map(i=>i.item_estoque_id),true),atualMap=new Map(atuais.map(i=>[i.id,i]));
        for(const i of dados.itens){
            const l=mapa.get(i.item_estoque_id);
            if(!l)throw new EstoqueErro('Mercadoria não pertence ao inventário.',400);
            if(referenciaMudou(l,atualMap.get(i.item_estoque_id)))throw new EstoqueErro('Saldo de '+l.nome_snapshot+' mudou. Atualize a referência e reconte.',409);
            const contagem=i.contagem===null?null:validarContagem(i.contagem,l.unidade_snapshot);
            await trx(L).where({inventario_id:id,item_estoque_id:i.item_estoque_id}).update({contagem,contado_por:contagem===null?null:usuarioId,contado_em:contagem===null?null:trx.fn.now()});
        }
        await trx(T).where({id}).update({versao:inv.versao+1});
        await log(trx,usuarioId,'ESTOQUE.INVENTARIO_CONTAR',id);
        return detalhe(trx,id);
    });
}
export async function revisarReferencias(valor,body,usuario) {
    const id=validarId(valor),usuarioId=validarId(usuario),versao=validarRevisao(body);
    return connection.transaction(async trx=>{
        const inv=await obter(trx,id,true);conferirVersao(inv,versao);
        const registros=await linhas(trx,id);
        const atuais=await saldos(trx,registros.map(i=>i.item_estoque_id),true),mapa=new Map(atuais.map(i=>[i.id,i]));
        let alterou=false;
        for(const l of registros){
            const i=mapa.get(l.item_estoque_id);
            if(!i?.ativo)throw new EstoqueErro('Mercadoria inativa: '+l.nome_snapshot+'. Reative ou cancele a conferência.',409);
            if(!referenciaMudou(l,i))continue;
            await trx(L).where({inventario_id:id,item_estoque_id:l.item_estoque_id}).update({saldo_referencia:i.saldo,movimento_referencia_id:i.movimento_id,referencia_em:trx.fn.now(),contagem:null,contado_por:null,contado_em:null});
            alterou=true;
        }
        if(alterou){await trx(T).where({id}).update({versao:inv.versao+1});await log(trx,usuarioId,'ESTOQUE.INVENTARIO_REVISAR',id);}
        return detalhe(trx,id);
    });
}
export async function finalizarInventario(valor,body,usuario) {
    const id=validarId(valor),usuarioId=validarId(usuario),dados=validarEncerramento(body);
    return connection.transaction(async trx=>{
        const inv=await obter(trx,id,true);
        if(inv.status==='FINALIZADO')return detalhe(trx,id);
        conferirVersao(inv,dados.versao);
        const registros=await linhas(trx,id);
        const atuais=await saldos(trx,registros.map(i=>i.item_estoque_id),true);
        const itens=calcularAjustes(registros,atuais);
        const ajuste=itens.length?await registrarMovimentacao(trx,{tipo:'AJUSTE',usuario_id:usuarioId,chave_idempotencia:'inventario:ajuste:'+id,origem_tipo:'INVENTARIO',origem_referencia:String(id),motivo:dados.motivo,itens}):null;
        await trx(T).where({id}).update({status:'FINALIZADO',versao:inv.versao+1,motivo_encerramento:dados.motivo,encerrado_por:usuarioId,encerrado_em:trx.fn.now(),operacao_id:ajuste?.operacao.id??null});
        await log(trx,usuarioId,'ESTOQUE.INVENTARIO_FINALIZAR',id);
        return detalhe(trx,id);
    });
}
export async function cancelarInventario(valor,body,usuario) {
    const id=validarId(valor),usuarioId=validarId(usuario),dados=validarEncerramento(body);
    return connection.transaction(async trx=>{
        const inv=await obter(trx,id,true);
        if(inv.status==='CANCELADO')return detalhe(trx,id);
        conferirVersao(inv,dados.versao);
        await trx(T).where({id}).update({status:'CANCELADO',versao:inv.versao+1,motivo_encerramento:dados.motivo,encerrado_por:usuarioId,encerrado_em:trx.fn.now()});
        await log(trx,usuarioId,'ESTOQUE.INVENTARIO_CANCELAR',id);
        return detalhe(trx,id);
    });
}
