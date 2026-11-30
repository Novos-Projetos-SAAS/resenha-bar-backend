import connection from '../../database/connection.js';
import { EstoqueErro, paraMilesimos } from './estoque.service.js';
import { validarCategoria, validarItem, validarId, validarFiltros } from './mercadorias.validation.js';

const SITUACAO = "CASE WHEN i.saldo = 0 THEN 'ESGOTADO' WHEN i.saldo <= i.estoque_minimo THEN 'BAIXO' ELSE 'ADEQUADO' END";

function traduzirErro(error) {
    if (error.code === '23505') throw new EstoqueErro('Já existe um cadastro com este nome de categoria, código ou código de barras.', 409);
    throw error;
}

async function auditar(trx, usuarioId, acao, id) {
    await trx('logs').insert({ usuario_id: usuarioId, tipo: 'ACAO', acao, descricao: 'Registro #' + id });
}

function consultaItens(db) {
    return db('itens_estoque as i')
        .leftJoin('categorias_estoque as c', 'i.categoria_id', 'c.id')
        .leftJoin('fornecedores as f', 'i.fornecedor_preferencial_id', 'f.id');
}
function selecionar(db, q) {
    return q.select('i.*', 'c.nome as categoria_nome', 'f.nome as fornecedor_nome', db.raw(SITUACAO + ' as situacao'));
}
async function obter(db, id) {
    const item = await selecionar(db, consultaItens(db)).where('i.id', id).first();
    if (!item) throw new EstoqueErro('Mercadoria não encontrada.', 404);
    return item;
}

export async function listarMercadorias(query) {
    const { termo, ativo, situacao, categoria_id, pagina, limite } = validarFiltros(query);
    const q = consultaItens(connection);
    if (ativo) q.where('i.ativo', ativo === 'true');
    if (categoria_id) q.where('i.categoria_id', categoria_id);
    if (situacao) q.whereRaw('(' + SITUACAO + ') = ?', [situacao]);
    if (termo) {
        const busca = '%' + termo + '%';
        q.where(b => b.whereILike('i.nome', busca).orWhereILike('i.codigo', busca).orWhereILike('i.codigo_barras', busca).orWhereILike('c.nome', busca));
    }
    const [itens, contagem] = await Promise.all([
        selecionar(connection, q.clone()).orderBy('i.nome').orderBy('i.id').limit(limite).offset((pagina - 1) * limite),
        q.clone().count({ total: 'i.id' }).first()
    ]);
    const total = Number(contagem.total);
    return { itens, paginacao: { total_registros: total, pagina_atual: pagina, limite_por_pagina: limite, total_paginas: Math.max(1, Math.ceil(total / limite)) } };
}

export async function resumoMercadorias() {
    const registros = await connection('itens_estoque as i').where('i.ativo', true)
        .select(connection.raw(SITUACAO + ' as situacao')).count({ total: '*' }).groupByRaw(SITUACAO);
    const resumo = { total: 0, adequado: 0, baixo: 0, esgotado: 0 };
    for (const r of registros) {
        resumo[r.situacao.toLowerCase()] = Number(r.total);
        resumo.total += Number(r.total);
    }
    return resumo;
}

export const obterMercadoria = valor => obter(connection, validarId(valor));

export async function listarOpcoes() {
    const [categorias, fornecedores] = await Promise.all([
        connection('categorias_estoque').select('id', 'nome', 'ativo').orderBy('nome'),
        connection('fornecedores').select('id', 'nome', 'ativo').orderBy('nome')
    ]);
    return { categorias, fornecedores };
}

async function verificarVinculos(trx, dados, atual) {
    for (const [campo, tabela, mensagem] of [
        ['categoria_id', 'categorias_estoque', 'Categoria não encontrada ou inativa.'],
        ['fornecedor_preferencial_id', 'fornecedores', 'Fornecedor não encontrado ou inativo.']
    ]) {
        if (dados[campo] != null && dados[campo] !== atual?.[campo]) {
            const registro = await trx(tabela).where({ id: dados[campo], ativo: true }).forShare().first();
            if (!registro) throw new EstoqueErro(mensagem, 409);
        }
    }
}

export async function criarMercadoria(body, usuarioId) {
    const dados = validarItem(body);
    try {
        return await connection.transaction(async trx => {
            await verificarVinculos(trx, dados);
            const [item] = await trx('itens_estoque').insert(dados).returning('*');
            await auditar(trx, usuarioId, 'ESTOQUE.CRIAR_ITEM', item.id);
            return obter(trx, item.id);
        });
    } catch (error) { traduzirErro(error); }
}

export async function editarMercadoria(valor, body, usuarioId) {
    const id = validarId(valor);
    try {
        return await connection.transaction(async trx => {
            const atual = await trx('itens_estoque').where({ id }).forUpdate().first();
            if (!atual) throw new EstoqueErro('Mercadoria não encontrada.', 404);
            const dados = validarItem(body, atual);
            await verificarVinculos(trx, dados, atual);
            await trx('itens_estoque').where({ id }).update({ ...dados, atualizado_em: trx.fn.now() });
            await auditar(trx, usuarioId, 'ESTOQUE.EDITAR_ITEM', id);
            return obter(trx, id);
        });
    } catch (error) { traduzirErro(error); }
}

export async function alterarStatusMercadoria(valor, ativo, usuarioId) {
    const id = validarId(valor);
    if (typeof ativo !== 'boolean') throw new EstoqueErro('Informe um status válido.');
    return connection.transaction(async trx => {
        const atual = await trx('itens_estoque').where({ id }).forUpdate().first();
        if (!atual) throw new EstoqueErro('Mercadoria não encontrada.', 404);
        if (atual.ativo === ativo) return obter(trx, id);
        if (!ativo) {
            if (paraMilesimos(atual.saldo) !== 0n) throw new EstoqueErro('Zere o saldo por uma movimentação justificada antes de inativar.', 409);
            const vinculo = await trx('produtos_estoque').where('item_estoque_id', id).first();
            if (vinculo) throw new EstoqueErro('Remova os vínculos com fichas técnicas antes de inativar.', 409);
        }
        if (ativo && atual.categoria_id) {
            const categoria = await trx('categorias_estoque').where({ id: atual.categoria_id, ativo: true }).forShare().first();
            if (!categoria) throw new EstoqueErro('Reative ou altere a categoria antes de reativar a mercadoria.', 409);
        }
        await trx('itens_estoque').where({ id }).update({ ativo, atualizado_em: trx.fn.now() });
        await auditar(trx, usuarioId, ativo ? 'ESTOQUE.REATIVAR_ITEM' : 'ESTOQUE.INATIVAR_ITEM', id);
        return obter(trx, id);
    });
}

export async function criarCategoria(body, usuarioId) {
    const dados = validarCategoria(body);
    try {
        return await connection.transaction(async trx => {
            const [categoria] = await trx('categorias_estoque').insert(dados).returning('*');
            await auditar(trx, usuarioId, 'ESTOQUE.CRIAR_CATEGORIA', categoria.id);
            return categoria;
        });
    } catch (error) { traduzirErro(error); }
}

export async function editarCategoria(valor, body, usuarioId) {
    const id = validarId(valor);
    const dados = validarCategoria(body);
    try {
        return await connection.transaction(async trx => {
            const [categoria] = await trx('categorias_estoque').where({ id }).update(dados).returning('*');
            if (!categoria) throw new EstoqueErro('Categoria não encontrada.', 404);
            await auditar(trx, usuarioId, 'ESTOQUE.EDITAR_CATEGORIA', id);
            return categoria;
        });
    } catch (error) { traduzirErro(error); }
}

export async function alterarStatusCategoria(valor, ativo, usuarioId) {
    const id = validarId(valor);
    if (typeof ativo !== 'boolean') throw new EstoqueErro('Informe um status válido.');
    return connection.transaction(async trx => {
        const atual = await trx('categorias_estoque').where({ id }).forUpdate().first();
        if (!atual) throw new EstoqueErro('Categoria não encontrada.', 404);
        if (atual.ativo === ativo) return atual;
        if (!ativo && await trx('itens_estoque').where({ categoria_id: id, ativo: true }).first()) {
            throw new EstoqueErro('Existem mercadorias ativas nesta categoria.', 409);
        }
        const [categoria] = await trx('categorias_estoque').where({ id }).update({ ativo }).returning('*');
        await auditar(trx, usuarioId, ativo ? 'ESTOQUE.REATIVAR_CATEGORIA' : 'ESTOQUE.INATIVAR_CATEGORIA', id);
        return categoria;
    });
}
