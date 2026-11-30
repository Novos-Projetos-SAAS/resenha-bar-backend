import { EstoqueErro, paraMilesimos, deMilesimos } from './estoque.service.js';

export const UNIDADES = ['UN', 'KG', 'G', 'L', 'ML'];
const CAMPOS_ITEM = new Set(['nome', 'categoria_id', 'fornecedor_preferencial_id', 'codigo', 'codigo_barras', 'unidade', 'estoque_minimo', 'estoque_ideal', 'custo_unitario']);

export function validarId(valor) {
    if ((typeof valor !== 'string' && typeof valor !== 'number') || !/^\d+$/.test(String(valor))) throw new EstoqueErro('Identificador inválido.');
    const id = Number(valor);
    if (!Number.isInteger(id) || id <= 0 || id > 2147483647) throw new EstoqueErro('Identificador inválido.');
    return id;
}

function objeto(body, campos) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new EstoqueErro('Dados inválidos.');
    for (const campo of Object.keys(body)) if (!campos.has(campo)) throw new EstoqueErro('Campo não permitido: ' + campo + '.');
}

export function texto(v, max, campo, obrigatorio = false) {
    if (v == null || v === '') {
        if (obrigatorio) throw new EstoqueErro('Informe ' + campo + '.');
        return null;
    }
    if (typeof v !== 'string' || v.trim().length > max || (obrigatorio && !v.trim())) throw new EstoqueErro('Valor inválido para ' + campo + '.');
    return v.trim() || null;
}

function quantidade(v, unidade, campo) {
    const n = paraMilesimos(v);
    if (n < 0n || (unidade === 'UN' && n % 1000n !== 0n)) throw new EstoqueErro('Quantidade inválida para ' + campo + '.');
    return deMilesimos(n);
}

function custo(v) {
    if (v == null || v === '') return null;
    if ((typeof v !== 'string' && typeof v !== 'number') || !/^\d{1,11}(?:\.\d{1,4})?$/.test(String(v))) throw new EstoqueErro('Custo inválido. Use até quatro casas decimais.');
    const [i, f = ''] = String(v).split('.');
    return BigInt(i).toString() + '.' + f.padEnd(4, '0');
}

export function validarCategoria(body) {
    objeto(body, new Set(['nome']));
    return { nome: texto(body.nome, 100, 'o nome da categoria', true) };
}

// A unidade é fixa após o cadastro; mudanças exigem um novo item e transferência auditada.
export function validarItem(body, atual = null) {
    objeto(body, CAMPOS_ITEM);
    if (atual && !Object.keys(body).length) throw new EstoqueErro('Nenhum campo informado.');
    const dados = {};
    if (!atual || Object.hasOwn(body, 'nome')) dados.nome = texto(body.nome, 160, 'o nome da mercadoria', true);
    const unidade = Object.hasOwn(body, 'unidade') ? body.unidade : atual?.unidade;
    if (!UNIDADES.includes(unidade)) throw new EstoqueErro('Selecione uma unidade de medida válida.');
    if (atual && unidade !== atual.unidade) throw new EstoqueErro('A unidade de medida não pode ser alterada após o cadastro.', 409);
    if (!atual) dados.unidade = unidade;
    for (const campo of ['categoria_id', 'fornecedor_preferencial_id']) {
        if (Object.hasOwn(body, campo)) dados[campo] = body[campo] == null || body[campo] === '' ? null : validarId(body[campo]);
    }
    for (const campo of ['codigo', 'codigo_barras']) {
        if (Object.hasOwn(body, campo)) dados[campo] = texto(body[campo], 80, campo);
    }
    if (!atual || Object.hasOwn(body, 'estoque_minimo')) dados.estoque_minimo = quantidade(Object.hasOwn(body, 'estoque_minimo') ? body.estoque_minimo : '0', unidade, 'estoque mínimo');
    if (Object.hasOwn(body, 'estoque_ideal')) dados.estoque_ideal = body.estoque_ideal == null || body.estoque_ideal === '' ? null : quantidade(body.estoque_ideal, unidade, 'estoque ideal');
    const minimo = dados.estoque_minimo ?? atual?.estoque_minimo ?? '0';
    const ideal = Object.hasOwn(dados, 'estoque_ideal') ? dados.estoque_ideal : atual?.estoque_ideal;
    if (ideal != null && paraMilesimos(ideal) < paraMilesimos(minimo)) throw new EstoqueErro('O estoque ideal deve ser maior ou igual ao mínimo.');
    if (Object.hasOwn(body, 'custo_unitario')) dados.custo_unitario = custo(body.custo_unitario);
    return dados;
}

export function validarFiltros(query = {}) {
    const termo = texto(query.termo ?? '', 160, 'busca') ?? '';
    const inteiro = (valor, padrao, max) => {
        if (valor == null) return padrao;
        if (typeof valor !== 'string' && typeof valor !== 'number') throw new EstoqueErro('Paginação inválida.');
        if (!/^\d+$/.test(String(valor)) || Number(valor) < 1 || Number(valor) > max) throw new EstoqueErro('Paginação inválida.');
        return Number(valor);
    };
    const ativo = query.ativo ?? '';
    const situacao = query.situacao ?? '';
    if (!['', 'true', 'false'].includes(ativo) || !['', 'BAIXO', 'ESGOTADO', 'ADEQUADO'].includes(situacao)) throw new EstoqueErro('Filtro inválido.');
    return { termo, ativo, situacao, categoria_id: query.categoria_id ? validarId(query.categoria_id) : null, pagina: inteiro(query.pagina, 1, 100000), limite: inteiro(query.limite, 10, 100) };
}
