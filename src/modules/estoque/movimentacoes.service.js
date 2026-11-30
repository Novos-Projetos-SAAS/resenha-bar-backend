import connection from '../../database/connection.js';
import { registrarOperacao, EstoqueErro } from './estoque.service.js';
import { validarId } from './mercadorias.validation.js';
import { prepararMovimentacaoManual, validarHistorico } from './movimentacoes.validation.js';

const camposOperacao = ['o.id as operacao_id','o.tipo','o.usuario_id','o.fornecedor_id','o.origem_tipo','o.origem_referencia','o.motivo','o.ocorrido_em','o.criado_em as registrado_em','o.operacao_original_id','u.nome as usuario_nome','f.nome as fornecedor_nome'];
function consulta(db) {
    return db('estoque_movimentacoes as m').join('estoque_operacoes as o','m.operacao_id','o.id')
        .leftJoin('usuarios as u','o.usuario_id','u.id').leftJoin('fornecedores as f','o.fornecedor_id','f.id');
}
function selecionar(q) {
    return q.select('m.id','m.item_estoque_id','m.nome_item_snapshot','m.unidade_snapshot','m.saldo_anterior','m.quantidade','m.saldo_posterior', ...camposOperacao);
}
export async function criarMovimentacaoManual(body, usuarioId) {
    const dados = prepararMovimentacaoManual(body, usuarioId);
    const resultado = await registrarOperacao(connection, dados);
    const { chave_idempotencia, request_hash, ...operacao } = resultado.operacao;
    return { ...resultado, operacao };
}
export async function listarHistorico(query) {
    const filtros = validarHistorico(query);
    const q = consulta(connection);
    if (filtros.tipo) q.where('o.tipo', filtros.tipo);
    if (filtros.item_estoque_id) q.where('m.item_estoque_id', filtros.item_estoque_id);
    if (filtros.fornecedor_id) q.where('o.fornecedor_id', filtros.fornecedor_id);
    // Datas civis do estabelecimento, sem depender do timezone do servidor.
    if (filtros.inicio) q.whereRaw("o.ocorrido_em >= (?::date::timestamp AT TIME ZONE 'America/Sao_Paulo')", [filtros.inicio]);
    if (filtros.fim) q.whereRaw("o.ocorrido_em < ((?::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo')", [filtros.fim]);
    if (filtros.termo) {
        const termo = '%' + filtros.termo + '%';
        q.where(b => b.whereILike('m.nome_item_snapshot',termo).orWhereILike('o.origem_referencia',termo).orWhereILike('f.nome',termo).orWhereILike('o.motivo',termo));
    }
    const [movimentacoes, contagem] = await Promise.all([
        selecionar(q.clone()).orderBy('m.id','desc').limit(filtros.limite).offset((filtros.pagina-1)*filtros.limite),
        q.clone().count({total:'m.id'}).first()
    ]);
    const total = Number(contagem.total);
    return { movimentacoes, paginacao: { total_registros: total, pagina_atual:filtros.pagina, limite_por_pagina:filtros.limite, total_paginas:Math.max(1,Math.ceil(total/filtros.limite)) } };
}
export async function detalharOperacao(valor) {
    const id = validarId(valor);
    const operacao = await connection('estoque_operacoes as o').leftJoin('usuarios as u','o.usuario_id','u.id')
        .leftJoin('fornecedores as f','o.fornecedor_id','f.id').select(...camposOperacao).where('o.id',id).first();
    if (!operacao) throw new EstoqueErro('Operação não encontrada.',404);
    const movimentacoes = await selecionar(consulta(connection)).where('o.id',id).orderBy('m.id');
    return { operacao, movimentacoes };
}
