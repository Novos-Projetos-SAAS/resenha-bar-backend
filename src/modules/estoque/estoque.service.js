import { createHash } from 'node:crypto';

const LIMITE = 999999999999999n;
const TIPOS_ENTRADA = new Set(['INICIAL', 'COMPRA', 'ESTORNO']);
const TIPOS_SAIDA = new Set(['VENDA_RAPIDA', 'PEDIDO_COMANDA', 'PEDIDO_QR', 'PERDA', 'VENCIMENTO', 'CONSUMO_INTERNO', 'CORTESIA', 'DEVOLUCAO_FORNECEDOR']);
const TIPOS_VENDA = new Set(['VENDA_RAPIDA', 'PEDIDO_COMANDA', 'PEDIDO_QR']);

export class EstoqueErro extends Error {
    constructor(message, status = 400) {
        super(message);
        this.name = 'EstoqueErro';
        this.status = status;
        this.statusCode = status;
    }
}

// NUMERIC(15,3) representado em milésimos inteiros. Nunca arredondar uma quantidade.
export function paraMilesimos(valor) {
    if (typeof valor !== 'string' && typeof valor !== 'number') throw new EstoqueErro('Quantidade inválida.');
    const texto = String(valor);
    if (!/^-?\d{1,12}(?:\.\d{1,3})?$/.test(texto)) throw new EstoqueErro('Quantidade inválida: utilize até três casas decimais.');
    const negativo = texto.startsWith('-');
    const [inteiro, fracao = ''] = texto.replace(/^-/, '').split('.');
    const n = BigInt(inteiro) * 1000n + BigInt(fracao.padEnd(3, '0'));
    return negativo ? -n : n;
}

export function deMilesimos(n) {
    if (typeof n !== 'bigint' || n > LIMITE || n < -LIMITE) throw new EstoqueErro('Quantidade excede o limite permitido.');
    const abs = n < 0n ? -n : n;
    return (n < 0n ? '-' : '') + (abs / 1000n).toString() + '.' + (abs % 1000n).toString().padStart(3, '0');
}

function id(valor, opcional = false) {
    if (opcional && valor == null) return null;
    if (!Number.isSafeInteger(valor) || valor <= 0 || valor > 2147483647) throw new EstoqueErro('Identificador inválido.');
    return valor;
}

function texto(valor, limite, obrigatorio = false) {
    if (valor == null && !obrigatorio) return null;
    if (typeof valor !== 'string' || valor.trim().length > limite || (obrigatorio && !valor.trim())) {
        throw new EstoqueErro('Texto inválido ou acima do limite.');
    }
    return valor.trim() || null;
}

function dataIso(valor) {
    if (valor == null) return null;
    if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(valor)) {
        throw new EstoqueErro('Informe uma data ISO com fuso horário.');
    }
    const d = new Date(valor);
    if (Number.isNaN(d.getTime())) throw new EstoqueErro('Data inválida.');
    return d.toISOString();
}

export function normalizarOperacao(entrada) {
    if (!entrada || typeof entrada !== 'object') throw new EstoqueErro('Operação inválida.');
    const tipo = entrada.tipo;
    // ESTORNO é interno; endpoints manuais não permitem este tipo.
    if (!TIPOS_ENTRADA.has(tipo) && !TIPOS_SAIDA.has(tipo) && tipo !== 'AJUSTE') throw new EstoqueErro('Tipo de operação não permitido.');
    if (!Array.isArray(entrada.itens) || !entrada.itens.length || entrada.itens.length > 200) throw new EstoqueErro('Informe de 1 a 200 itens.');
    const agregados = new Map();
    for (const item of entrada.itens) {
        if (!item || typeof item !== 'object') throw new EstoqueErro('Item inválido.');
        const itemId = id(item.item_estoque_id);
        const quantidade = paraMilesimos(item.quantidade);
        if (!quantidade || (TIPOS_ENTRADA.has(tipo) && quantidade < 0n) || (TIPOS_SAIDA.has(tipo) && quantidade > 0n)) {
            throw new EstoqueErro('Sinal de quantidade incompatível com a operação.');
        }
        const anterior = agregados.get(itemId);
        if (anterior !== undefined && (anterior < 0n) !== (quantidade < 0n)) throw new EstoqueErro('Não misture sinais para um mesmo item.');
        agregados.set(itemId, (anterior ?? 0n) + quantidade);
    }
    const itens = [...agregados].sort(([a], [b]) => a - b).map(([item_estoque_id, quantidade]) => ({
        item_estoque_id, quantidade: deMilesimos(quantidade)
    }));
    const motivoObrigatorio = ['ESTORNO', 'AJUSTE', 'PERDA', 'VENCIMENTO', 'CONSUMO_INTERNO', 'CORTESIA', 'DEVOLUCAO_FORNECEDOR'].includes(tipo);
    const operacao = {
        tipo,
        chave_idempotencia: texto(entrada.chave_idempotencia, 160, true),
        usuario_id: id(entrada.usuario_id, tipo === 'PEDIDO_QR'),
        fornecedor_id: id(entrada.fornecedor_id, true),
        origem_tipo: texto(entrada.origem_tipo, 40, (TIPOS_VENDA.has(tipo) || tipo === 'ESTORNO')),
        origem_referencia: texto(entrada.origem_referencia, 160, TIPOS_VENDA.has(tipo) || tipo === 'ESTORNO'),
        motivo: texto(entrada.motivo, 2000, motivoObrigatorio),
        ocorrido_em: dataIso(entrada.ocorrido_em),
        itens
    };
    if (tipo === 'ESTORNO') operacao.operacao_original_id = id(entrada.operacao_original_id);
    else if (entrada.operacao_original_id != null) throw new EstoqueErro('Operação original só se aplica a estornos.');
    if (operacao.origem_referencia && !operacao.origem_tipo) throw new EstoqueErro('Informe o tipo da origem.');
    return operacao;
}

export function calcularMovimento(saldo, quantidade, unidade) {
    const anterior = paraMilesimos(saldo);
    const delta = paraMilesimos(quantidade);
    const posterior = anterior + delta;
    if (anterior < 0n || posterior < 0n) throw new EstoqueErro('Estoque insuficiente.', 409);
    if (!delta) throw new EstoqueErro('Movimentação com quantidade zero.');
    if (!['UN', 'KG', 'G', 'L', 'ML'].includes(unidade)) throw new EstoqueErro('Unidade inválida.');
    if (unidade === 'UN' && (anterior % 1000n !== 0n || delta % 1000n !== 0n)) throw new EstoqueErro('Itens em unidade exigem quantidades inteiras.');
    return { saldo_anterior: deMilesimos(anterior), quantidade: deMilesimos(delta), saldo_posterior: deMilesimos(posterior) };
}

async function carregarResultado(trx, operacao, repetida) {
    const movimentacoes = await trx('estoque_movimentacoes').where('operacao_id', operacao.id).orderBy('id');
    return { operacao, movimentacoes, repetida };
}

// Usar apenas internamente, com identidade e referências derivadas pelo servidor.
// A transação fornecida deve incluir também a venda/pedido quando houver integração.
export async function registrarMovimentacao(trx, entrada) {
    const { itens, ...dados } = normalizarOperacao(entrada);
    const { chave_idempotencia, ...payload } = dados;
    const request_hash = createHash('sha256').update(JSON.stringify({ ...payload, itens })).digest('hex');
    await trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', ['estoque:' + chave_idempotencia]);
    const existente = await trx('estoque_operacoes').where({ chave_idempotencia }).first();
    if (existente) {
        if (existente.request_hash !== request_hash) throw new EstoqueErro('Chave de idempotência já utilizada para outra operação.', 409);
        return carregarResultado(trx, existente, true);
    }
    if (dados.tipo === 'ESTORNO') {
        const original = await trx('estoque_operacoes').where({id:dados.operacao_original_id}).forUpdate().first();
        if (!original || !TIPOS_VENDA.has(original.tipo)) throw new EstoqueErro('Baixa original inválida para estorno.',409);
        const baixas = await trx('estoque_movimentacoes').where({operacao_id:original.id});
        const estornos = await trx('estoque_movimentacoes as m').join('estoque_operacoes as o','o.id','m.operacao_id')
            .where('o.operacao_original_id',original.id).where('o.tipo','ESTORNO').select('m.item_estoque_id','m.quantidade');
        const limites = new Map(baixas.map(b=>[b.item_estoque_id,-paraMilesimos(b.quantidade)]));
        for(const e of estornos) limites.set(e.item_estoque_id,(limites.get(e.item_estoque_id)||0n)-paraMilesimos(e.quantidade));
        for(const i of itens) if(paraMilesimos(i.quantidade)>(limites.get(i.item_estoque_id)||0n)) throw new EstoqueErro('Devolução excede o consumo original.',409);
    }
    if (dados.fornecedor_id !== null) {
        const fornecedor = await trx('fornecedores').where({ id: dados.fornecedor_id, ativo: true }).first();
        if (!fornecedor) throw new EstoqueErro('Fornecedor não encontrado ou inativo.', 404);
    }

    // Todos os saldos são bloqueados em ordem crescente para reduzir deadlocks.
    const ids = itens.map(item => item.item_estoque_id);
    const registros = await trx('itens_estoque').whereIn('id', ids).orderBy('id').forUpdate();
    if (registros.length !== ids.length) throw new EstoqueErro('Mercadoria não encontrada.', 404);
    const calculados = registros.map((registro, i) => {
        if (!registro.ativo) throw new EstoqueErro('Mercadoria inativa: ' + registro.nome, 409);
        return { registro, movimento: calcularMovimento(registro.saldo, itens[i].quantidade, registro.unidade) };
    });
    if (dados.tipo === 'INICIAL') {
        const anterior = await trx('estoque_movimentacoes').whereIn('item_estoque_id', ids).first();
        if (anterior) throw new EstoqueErro('Mercadoria já possui histórico. Utilize uma entrada ou ajuste.', 409);
    }

    const [operacao] = await trx('estoque_operacoes').insert({
        ...dados, request_hash, ocorrido_em: dados.ocorrido_em ?? trx.fn.now()
    }).returning('*');
    const movimentacoes = [];
    for (const { registro, movimento } of calculados) {
        await trx('itens_estoque').where('id', registro.id).update({ saldo: movimento.saldo_posterior, atualizado_em: trx.fn.now() });
        const [linha] = await trx('estoque_movimentacoes').insert({
            operacao_id: operacao.id, item_estoque_id: registro.id,
            nome_item_snapshot: registro.nome, unidade_snapshot: registro.unidade, ...movimento
        }).returning('*');
        movimentacoes.push(linha);
    }
    return { operacao, movimentacoes, repetida: false };
}

export function registrarOperacao(knex, entrada) {
    return knex.transaction(trx => registrarMovimentacao(trx, entrada));
}
