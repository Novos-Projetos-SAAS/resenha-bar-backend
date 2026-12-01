import { paraMilesimos,deMilesimos } from './estoque.service.js';
export function tipoAlerta(item){
    if(!item?.ativo)return null;
    const saldo=paraMilesimos(item.saldo);
    if(saldo===0n)return 'ESTOQUE_ESGOTADO';
    return saldo<=paraMilesimos(item.estoque_minimo)?'ESTOQUE_BAIXO':null;
}
export function sugestaoCompra(item){
    if(!tipoAlerta(item)||item.estoque_ideal==null)return null;
    const delta=paraMilesimos(item.estoque_ideal)-paraMilesimos(item.saldo);
    return delta>0n?deMilesimos(delta):null;
}
export function decidirAlerta(item,pendente){
    const tipo=tipoAlerta(item);
    return {resolver:!!pendente&&pendente.tipo!==tipo,criar:!!tipo&&pendente?.tipo!==tipo,tipo};
}
