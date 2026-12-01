import { decidirAlerta } from './reposicao.utils.js';
import realtime from '../notificacoes/notificacoes.realtime.js';
import repo from '../notificacoes/notificacoes.repository.js';

async function destinatarios(trx){
    const usuarios=await trx('usuarios as u').join('cargos as c','u.cargo_id','c.id')
        .where('u.ativo',true).whereNull('u.deletado_em')
        .where(q=>q.where('c.id',1).orWhereRaw("LOWER(c.nome) IN ('admin','administrador')").orWhereExists(function(){
            this.select('pu.usuario_id').from('permissoes_usuarios as pu').join('permissoes as p','p.id','pu.permissao_id')
                .whereRaw('pu.usuario_id=u.id').where('p.nome','estoque.listar');
        })).select('u.id');
    return usuarios.map(u=>u.id);
}
// Reconciliação separada das vendas: falha de alerta nunca desfaz pedido/compra.
export async function reconciliarAlertaItem(db,id, emissor=realtime){
    const eventos=await db.transaction(async trx=>{
        const item=await trx('itens_estoque').where({id}).forUpdate().first();
        if(!item)return [];
        const pendente=await trx('notificacoes').where({item_estoque_id:id}).whereNull('resolvida_em').first();
        const acao=decidirAlerta(item,pendente),resultado=[];
        if(acao.resolver){
            const [n]=await trx('notificacoes').where({id:pendente.id}).update({resolvida_em:trx.fn.now()}).returning('*');
            resultado.push({metodo:'emitirResolucao',notificacao:{...n,destinatarios:await repo.listarDestinatariosDaNotificacao(trx,n.id)}});
        }
        if(acao.criar){
            const usuarios=await destinatarios(trx);
            if(!usuarios.length)return resultado;
            const titulo=acao.tipo==='ESTOQUE_ESGOTADO'?'Estoque esgotado':'Estoque baixo';
            const n=await repo.criarNotificacao(trx,{tipo:acao.tipo,item_estoque_id:id,titulo,
                mensagem:(item.nome+' · saldo '+item.saldo+' '+item.unidade+' · mínimo '+item.estoque_minimo).slice(0,255),
                dados:{item_estoque_id:id,saldo:item.saldo,unidade:item.unidade,estoque_minimo:item.estoque_minimo}});
            await repo.materializarDestinatarios(trx,n.id,usuarios);
            resultado.push({metodo:'emitirNova',notificacao:{...n,destinatarios:usuarios}});
        }
        return resultado;
    });
    for(const e of eventos)await emissor[e.metodo](e.notificacao);
    return eventos.length;
}
export async function reconciliarAlertasEstoque(db){
    let ultimo=0,alteracoes=0;
    // Paginação por ID: inclui itens com alerta pendente, mesmo já reabastecidos/inativados.
    while(true){
        const itens=await db('itens_estoque as i').select('i.id').where('i.id','>',ultimo)
            .where(q=>q.where(b=>b.where('i.ativo',true).whereRaw('i.saldo <= i.estoque_minimo')).orWhereExists(function(){
                this.select('n.id').from('notificacoes as n').whereRaw('n.item_estoque_id=i.id').whereNull('n.resolvida_em');
            })).orderBy('i.id').limit(100);
        if(!itens.length)break;
        for(const i of itens){alteracoes+=await reconciliarAlertaItem(db,i.id);ultimo=i.id;}
    }
    return alteracoes;
}
