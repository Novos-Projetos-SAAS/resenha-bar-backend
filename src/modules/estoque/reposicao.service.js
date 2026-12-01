import connection from '../../database/connection.js';
import { validarFiltros, validarId } from './mercadorias.validation.js';
import { sugestaoCompra,tipoAlerta } from './reposicao.utils.js';
import { EstoqueErro } from './estoque.service.js';

export async function listarReposicao(query={}){
    const {termo,categoria_id,pagina,limite,situacao}=validarFiltros(query);
    if(situacao==='ADEQUADO')throw new EstoqueErro('Filtro de reposição inválido.');
    const fornecedor=query.fornecedor_id?validarId(query.fornecedor_id):null;
    const q=connection('itens_estoque as i').leftJoin('fornecedores as f','f.id','i.fornecedor_preferencial_id')
        .leftJoin('categorias_estoque as c','c.id','i.categoria_id').where('i.ativo',true)
        .whereRaw('i.saldo <= i.estoque_minimo');
    if(situacao==='ESGOTADO')q.where('i.saldo',0);
    if(situacao==='BAIXO')q.where('i.saldo','>',0);
    if(categoria_id)q.where('i.categoria_id',categoria_id);
    if(fornecedor)q.where('i.fornecedor_preferencial_id',fornecedor);
    if(termo)q.where(b=>b.whereILike('i.nome','%'+termo+'%').orWhereILike('i.codigo','%'+termo+'%').orWhereILike('f.nome','%'+termo+'%'));
    const [rows,contagem]=await Promise.all([
        q.clone().select('i.id','i.nome','i.unidade','i.saldo','i.estoque_minimo','i.estoque_ideal','i.ativo','i.fornecedor_preferencial_id','f.nome as fornecedor_nome','f.ativo as fornecedor_ativo','c.nome as categoria_nome')
            .orderByRaw('CASE WHEN i.saldo=0 THEN 0 ELSE 1 END').orderBy('f.nome').orderBy('i.nome').orderBy('i.id').limit(limite).offset((pagina-1)*limite),
        q.clone().count({total:'i.id'}).first()
    ]);
    const total=Number(contagem.total);
    return {itens:rows.map(i=>({...i,situacao:tipoAlerta(i)==='ESTOQUE_ESGOTADO'?'ESGOTADO':'BAIXO',quantidade_sugerida:sugestaoCompra(i)})),paginacao:{pagina_atual:pagina,limite_por_pagina:limite,total_registros:total,total_paginas:Math.max(1,Math.ceil(total/limite))}};
}
