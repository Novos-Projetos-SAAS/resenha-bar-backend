import { EstoqueErro, normalizarOperacao, paraMilesimos, deMilesimos } from './estoque.service.js';
import { validarId, texto } from './mercadorias.validation.js';

export const PERMISSOES_MANUAIS = Object.freeze({
    INICIAL: 'estoque.entrada', COMPRA: 'estoque.entrada',
    PERDA: 'estoque.saida', VENCIMENTO: 'estoque.saida', CONSUMO_INTERNO: 'estoque.saida',
    CORTESIA: 'estoque.saida', DEVOLUCAO_FORNECEDOR: 'estoque.saida', AJUSTE: 'estoque.ajustar'
});
const ORIGENS = new Set(['NOTA_FISCAL','CUPOM_FISCAL','RECIBO','SEM_DOCUMENTO','OUTRA']);
const CAMPOS = new Set(['tipo','chave_idempotencia','fornecedor_id','origem_tipo','origem_referencia','motivo','ocorrido_em','itens']);
const CAMPOS_LINHA = new Set(['item_estoque_id','quantidade']);
const TIPOS_HISTORICO = new Set([...Object.keys(PERMISSOES_MANUAIS), 'VENDA_RAPIDA','PEDIDO_COMANDA','PEDIDO_QR','ESTORNO']);

export function permissaoManual(tipo) {
    if (typeof tipo !== 'string' || !Object.hasOwn(PERMISSOES_MANUAIS, tipo)) throw new EstoqueErro('Tipo de movimentação manual inválido.');
    return PERMISSOES_MANUAIS[tipo];
}
function somenteCampos(v, campos) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new EstoqueErro('Dados inválidos.');
    for (const k of Object.keys(v)) if (!campos.has(k)) throw new EstoqueErro('Campo não permitido: ' + k + '.');
}

export function prepararMovimentacaoManual(body, usuarioId) {
    somenteCampos(body, CAMPOS);
    permissaoManual(body.tipo);
    const chave = body.chave_idempotencia;
    if (typeof chave !== 'string' || !/^[A-Za-z0-9_-]{16,100}$/.test(chave)) throw new EstoqueErro('Chave de idempotência inválida.');
    if (!Array.isArray(body.itens) || body.itens.length < 1 || body.itens.length > 200) throw new EstoqueErro('Informe de 1 a 200 itens da operação.');
    const origem = body.origem_tipo == null || body.origem_tipo === '' ? null : body.origem_tipo;
    if (origem !== null && !ORIGENS.has(origem)) throw new EstoqueErro('Tipo de origem inválido.');
    const fornecedor = body.fornecedor_id == null || body.fornecedor_id === '' ? null : validarId(body.fornecedor_id);
    if (fornecedor !== null && !['COMPRA','INICIAL','DEVOLUCAO_FORNECEDOR'].includes(body.tipo)) throw new EstoqueErro('Fornecedor não se aplica a esta operação.');
    const itens = body.itens.map(linha => {
        somenteCampos(linha, CAMPOS_LINHA);
        // API manual recebe quantidade com sinal: positiva para entrada, negativa para saída.
        return { item_estoque_id: validarId(linha.item_estoque_id), quantidade: deMilesimos(paraMilesimos(linha.quantidade)) };
    });
    const entrada = normalizarOperacao({
        ...body, origem_tipo: origem, fornecedor_id: fornecedor, usuario_id: validarId(usuarioId),
        chave_idempotencia: 'manual:' + validarId(usuarioId) + ':' + chave, itens
    });
    if (entrada.ocorrido_em && Date.parse(entrada.ocorrido_em) > Date.now()) throw new EstoqueErro('A data da movimentação não pode estar no futuro.');
    return entrada;
}

function inteiro(v, padrao, max) {
    if (v == null || v === '') return padrao;
    if (!['string','number'].includes(typeof v) || !/^\d+$/.test(String(v)) || Number(v) < 1 || Number(v) > max) throw new EstoqueErro('Paginação inválida.');
    return Number(v);
}
function dia(v) {
    if (v == null || v === '') return null;
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new EstoqueErro('Data inválida.');
    const d = new Date(v + 'T00:00:00Z');
    if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0,10) !== v) throw new EstoqueErro('Data inválida.');
    return v;
}
export function validarHistorico(query = {}) {
    const tipo = query.tipo || null;
    if (tipo !== null && !TIPOS_HISTORICO.has(tipo)) throw new EstoqueErro('Tipo de movimentação inválido.');
    const inicio = dia(query.inicio), fim = dia(query.fim);
    if (inicio && fim && inicio > fim) throw new EstoqueErro('Data inicial posterior à final.');
    return {
        tipo, inicio, fim, termo: texto(query.termo ?? '', 160, 'busca') ?? '',
        item_estoque_id: query.item_estoque_id ? validarId(query.item_estoque_id) : null,
        fornecedor_id: query.fornecedor_id ? validarId(query.fornecedor_id) : null,
        pagina: inteiro(query.pagina, 1, 100000), limite: inteiro(query.limite, 20, 100)
    };
}
