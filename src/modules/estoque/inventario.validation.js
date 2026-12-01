import { EstoqueErro, paraMilesimos, deMilesimos } from './estoque.service.js';
import { validarId, texto } from './mercadorias.validation.js';

function campos(body,permitidos) {
    if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!permitidos.includes(k)))throw new EstoqueErro('Dados de inventário inválidos.');
}
export function validarCriacao(body) {
    campos(body,['chave','itens','observacao']);
    if(typeof body.chave!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(body.chave))throw new EstoqueErro('Chave inválida.');
    if(!Array.isArray(body.itens)||!body.itens.length||body.itens.length>200)throw new EstoqueErro('Selecione de 1 a 200 mercadorias.');
    const ids=body.itens.map(validarId).sort((a,b)=>a-b);
    if(new Set(ids).size!==ids.length)throw new EstoqueErro('Mercadorias duplicadas.');
    return {chave:body.chave,ids,observacao:texto(body.observacao,2000,'observação')};
}
export function validarContagem(valor,unidade) {
    const n=paraMilesimos(valor);
    if(n<0n||(unidade==='UN'&&n%1000n!==0n))throw new EstoqueErro('Contagem deve ser não negativa e respeitar a unidade.');
    return deMilesimos(n);
}
export function validarLancamento(body) {
    campos(body,['versao','itens']);
    if(!Array.isArray(body.itens)||!body.itens.length||body.itens.length>200)throw new EstoqueErro('Informe as contagens.');
    const ids=new Set();
    const itens=body.itens.map(i=>{
        campos(i,['item_estoque_id','contagem']);
        const item_estoque_id=validarId(i.item_estoque_id);
        if(ids.has(item_estoque_id))throw new EstoqueErro('Contagem duplicada.');
        ids.add(item_estoque_id);
        return {item_estoque_id,contagem:i.contagem===null?null:validarContagem(i.contagem)};
    });
    return {versao:validarId(body.versao),itens};
}
export function validarEncerramento(body,obrigatorio=true) {
    campos(body,['versao','motivo']);
    return {versao:validarId(body.versao),motivo:texto(body.motivo,2000,'a justificativa',obrigatorio)};
}
export function validarRevisao(body) {
    campos(body,['versao']);return validarId(body.versao);
}
export function referenciaMudou(linha,atual) {
    return !atual?.ativo||paraMilesimos(linha.saldo_referencia)!==paraMilesimos(atual.saldo)||
        (linha.movimento_referencia_id??null)!==(atual.movimento_id??null);
}
export function calcularAjustes(linhas,atuais) {
    const mapa=new Map(atuais.map(i=>[i.id,i]));
    const itens=[];
    for(const l of linhas){
        const atual=mapa.get(l.item_estoque_id);
        if(referenciaMudou(l,atual))throw new EstoqueErro('Estoque alterado após início da contagem: '+l.nome_snapshot+'. Atualize a referência e reconte.',409);
        if(l.contagem===null)throw new EstoqueErro('Existem mercadorias não contadas.',409);
        const delta=paraMilesimos(validarContagem(l.contagem,l.unidade_snapshot))-paraMilesimos(l.saldo_referencia);
        if(delta)itens.push({item_estoque_id:l.item_estoque_id,quantidade:deMilesimos(delta)});
    }
    return itens;
}
