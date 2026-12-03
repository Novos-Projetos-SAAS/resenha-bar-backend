import connection from '../../database/connection.js';
import { EstoqueErro } from '../estoque/estoque.service.js';
import { normalizarCnpj } from './cnpj.service.js';
import { normalizarCpf, exigirDocumento } from './documento.service.js';

const campos = { nome: 160, nome_fantasia: 160, telefone: 40, email: 160, contato: 120, inscricao_estadual: 40, observacoes: 2000 };
const camposEndereco = { logradouro: 180, numero: 30, complemento: 120, bairro: 100, cidade: 100, uf: 2, cep: 10 };

function texto(v, max, campo) {
    if (v == null || v === '') return null;
    if (typeof v !== 'string' || v.trim().length > max) throw new EstoqueErro('Valor inválido para ' + campo + '.');
    return v.trim() || null;
}

export function validarFornecedor(body, parcial = false) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new EstoqueErro('Dados inválidos.');
    const dados = {};
    for (const [campo, max] of Object.entries(campos)) {
        if (Object.hasOwn(body, campo)) dados[campo] = texto(body[campo], max, campo);
    }
    if ((!parcial || Object.hasOwn(dados, 'nome')) && !dados.nome) throw new EstoqueErro('Informe o nome ou razão social.');
    if (dados.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dados.email)) throw new EstoqueErro('E-mail inválido.');
    if (Object.hasOwn(body, 'cnpj')) {
        dados.cnpj = body.cnpj == null || body.cnpj === '' ? null : normalizarCnpj(body.cnpj);
    }
    if (Object.hasOwn(body, 'cpf')) dados.cpf = body.cpf == null || body.cpf === '' ? null : normalizarCpf(body.cpf);
    if (!parcial) exigirDocumento(dados);
    if (Object.hasOwn(body, 'endereco')) {
        if (body.endereco === null) dados.endereco = null;
        else {
            if (!body.endereco || typeof body.endereco !== 'object' || Array.isArray(body.endereco)) throw new EstoqueErro('Endereço inválido.');
            dados.endereco = Object.fromEntries(Object.entries(camposEndereco).map(([c, max]) => [c, texto(body.endereco[c], max, c)]));
            if (dados.endereco.uf) dados.endereco.uf = dados.endereco.uf.toUpperCase();
        }
    }
    if (parcial && !Object.keys(dados).length) throw new EstoqueErro('Nenhum campo válido informado.');
    return dados;
}

function idValido(valor) {
    const id = Number(valor);
    if (!Number.isInteger(id) || id <= 0 || id > 2147483647) throw new EstoqueErro('Identificador inválido.');
    return id;
}

async function auditar(trx, usuarioId, acao, id) {
    await trx('logs').insert({ usuario_id: usuarioId, tipo: 'ACAO', acao, descricao: 'Fornecedor #' + id });
}

function traduzirErro(error) {
    if (error.code === '23505' && error.constraint?.includes('cnpj')) throw new EstoqueErro('Este CNPJ já está cadastrado.', 409);
    if (error.code === '23505' && error.constraint?.includes('cpf')) throw new EstoqueErro('Este CPF já está cadastrado.', 409);
    if (error.code === '23514' && error.constraint === 'fornecedor_documento_obrigatorio') throw new EstoqueErro('Regularize o CPF ou CNPJ do fornecedor antes de alterar o cadastro.', 409);
    throw error;
}

export async function listarFornecedores({ termo = '', ativo, pagina = 1, limite = 10 } = {}) {
    if (typeof termo !== 'string' || termo.length > 160) throw new EstoqueErro('Busca inválida.');
    const p = Math.min(100000, Math.max(1, Math.floor(Number(pagina) || 1)));
    const l = Math.min(100, Math.max(1, Math.floor(Number(limite) || 10)));
    const query = connection('fornecedores');
    if (ativo === 'true' || ativo === 'false') query.where('ativo', ativo === 'true');
    if (termo.trim()) {
        const busca = '%' + termo.trim() + '%';
        const doc = '%' + termo.trim().replace(/[.\/-]/g, '').toUpperCase() + '%';
        query.where(q => q.whereILike('nome', busca).orWhereILike('nome_fantasia', busca).orWhereILike('cnpj', doc).orWhereILike('cpf', doc));
    }
    const [fornecedores, contagem] = await Promise.all([
        query.clone().orderBy('nome').orderBy('id').limit(l).offset((p - 1) * l),
        query.clone().count({ total: '*' }).first()
    ]);
    const total = Number(contagem.total);
    return { fornecedores, paginacao: { total_registros: total, pagina_atual: p, limite_por_pagina: l, total_paginas: Math.max(1, Math.ceil(total / l)) } };
}

export async function obterFornecedor(valor) {
    const fornecedor = await connection('fornecedores').where({ id: idValido(valor) }).first();
    if (!fornecedor) throw new EstoqueErro('Fornecedor não encontrado.', 404);
    return fornecedor;
}

export async function criarFornecedor(body, usuarioId) {
    const dados = validarFornecedor(body);
    try {
        return await connection.transaction(async trx => {
            const [registro] = await trx('fornecedores').insert(dados).returning('*');
            await auditar(trx, usuarioId, 'FORNECEDORES.CRIAR', registro.id);
            return registro;
        });
    } catch (error) { traduzirErro(error); }
}

export async function editarFornecedor(valor, body, usuarioId) {
    const id = idValido(valor);
    const dados = validarFornecedor(body, true);
    try {
        return await connection.transaction(async trx => {
            const atual = await trx('fornecedores').where({ id }).forUpdate().first();
            if (!atual) throw new EstoqueErro('Fornecedor não encontrado.', 404);
            exigirDocumento({ ...atual, ...dados });
            const [registro] = await trx('fornecedores').where({ id }).update({ ...dados, atualizado_em: trx.fn.now() }).returning('*');
            if (!registro) throw new EstoqueErro('Fornecedor não encontrado.', 404);
            await auditar(trx, usuarioId, 'FORNECEDORES.EDITAR', id);
            return registro;
        });
    } catch (error) { traduzirErro(error); }
}

export async function alterarStatusFornecedor(valor, ativo, usuarioId) {
    const id = idValido(valor);
    if (typeof ativo !== 'boolean') throw new EstoqueErro('Informe um status válido.');
    return connection.transaction(async trx => {
        const atual = await trx('fornecedores').where({ id }).forUpdate().first();
        if (!atual) throw new EstoqueErro('Fornecedor não encontrado.', 404);
        if (atual.ativo === ativo) return atual;
        exigirDocumento(atual);
        const [registro] = await trx('fornecedores').where({ id }).update({ ativo, atualizado_em: trx.fn.now() }).returning('*');
        await auditar(trx, usuarioId, ativo ? 'FORNECEDORES.REATIVAR' : 'FORNECEDORES.INATIVAR', id);
        return registro;
    });
}
