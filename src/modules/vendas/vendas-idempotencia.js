import { createHash } from 'node:crypto';
import { EstoqueErro } from '../estoque/estoque.service.js';

export function validarChaveVenda(chave) {
    if(typeof chave!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(chave))throw new EstoqueErro('Informe uma chave de idempotência válida para a venda.');
    return chave;
}
export function hashVenda({itens,observacao,pagamentos,forma_pagamento,valor_recebido}) {
    const normalizado={
        itens:itens.map(i=>({produto_id:i.produto_id,quantidade:i.quantidade,observacao:i.observacao??null})),
        observacao:observacao??null,
        pagamentos:Array.isArray(pagamentos)&&pagamentos.length?pagamentos.map(p=>({metodo_pagamento_id:p?.metodo_pagamento_id,valor:p?.valor,valor_recebido:p?.valor_recebido??null})):null,
        forma_pagamento:Array.isArray(pagamentos)&&pagamentos.length?null:forma_pagamento??null,
        valor_recebido:Array.isArray(pagamentos)&&pagamentos.length?null:valor_recebido??null
    };
    return createHash('sha256').update(JSON.stringify(normalizado)).digest('hex');
}
export async function buscarReplayVenda(trx,usuario_id,chave,hash) {
    await trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?,0))',['venda-rapida:'+usuario_id+':'+chave]);
    const registro=await trx('vendas_idempotencia').where({usuario_id,chave}).first();
    if(!registro)return null;
    if(registro.request_hash!==hash)throw new EstoqueErro('Chave já utilizada para outra venda.',409);
    const venda=await trx('vendas').where({id:registro.venda_id}).first();
    if(!venda)throw new EstoqueErro('Registro de venda inconsistente.',409);
    const itens=await trx('vendas_itens').where({venda_id:venda.id}).orderBy('id');
    const pagamentos=await trx('vendas_pagamentos').where({venda_id:venda.id}).orderBy('id');
    return {venda,itens,pagamentos,repetida:true};
}
