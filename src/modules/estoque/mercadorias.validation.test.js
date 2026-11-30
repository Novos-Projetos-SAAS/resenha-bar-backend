import test from 'node:test';
import assert from 'node:assert/strict';
import { validarItem, validarCategoria, validarFiltros, validarId } from './mercadorias.validation.js';

const base = { nome: 'Cerveja', unidade: 'UN', estoque_minimo: '12', estoque_ideal: '48' };
const atual = { ...base, id: 1, saldo: '20.000', estoque_minimo: '12.000', estoque_ideal: '48.000' };

test('cadastro começa sem campo saldo e normaliza limites e custo', () => {
    assert.deepEqual(validarItem({ ...base, custo_unitario: '4.125', fornecedor_preferencial_id: '2' }), {
        nome: 'Cerveja', unidade: 'UN', estoque_minimo: '12.000', estoque_ideal: '48.000', custo_unitario: '4.1250', fornecedor_preferencial_id: 2
    });
    assert.deepEqual(validarItem({ nome: 'Gelo', unidade: 'KG' }), { nome: 'Gelo', unidade: 'KG', estoque_minimo: '0.000' });
});
test('impede alterações de saldo, status, identificador e campos internos', () => {
    for (const campo of ['saldo', 'ativo', 'id', 'criado_em', 'atualizado_em']) {
        assert.throws(() => validarItem({ ...base, [campo]: 1 }));
        assert.throws(() => validarItem({ [campo]: 1 }, atual));
    }
});
test('quantidades fracionárias somente em unidades compatíveis', () => {
    assert.throws(() => validarItem({ ...base, estoque_minimo: '0.5' }));
    assert.equal(validarItem({ nome: 'Batata', unidade: 'KG', estoque_minimo: '0.125' }).estoque_minimo, '0.125');
    assert.throws(() => validarItem({ ...base, unidade: 'CX' }));
    assert.throws(() => validarItem({ ...base, estoque_minimo: '-1' }));
    assert.throws(() => validarItem({ ...base, unidade: 'KG', estoque_minimo: '0.0001' }));
});
test('limites consistentes também durante edição parcial', () => {
    assert.throws(() => validarItem({ ...base, estoque_ideal: '11' }));
    assert.throws(() => validarItem({ estoque_minimo: '49' }, atual));
    assert.throws(() => validarItem({ estoque_ideal: '11' }, atual));
    assert.deepEqual(validarItem({ estoque_ideal: null }, atual), { estoque_ideal: null });
});
test('unidade é imutável após cadastro', () => {
    assert.throws(() => validarItem({ unidade: 'ML' }, atual), { status: 409 });
    assert.deepEqual(validarItem({ unidade: 'UN', nome: 'Nova cerveja' }, atual), { nome: 'Nova cerveja' });
});
test('valida custo, nome e identificadores', () => {
    for (const custo_unitario of ['-1', '1.12345', 'NaN', '100000000000']) assert.throws(() => validarItem({ ...base, custo_unitario }));
    assert.throws(() => validarItem({ ...base, nome: ' ' }));
    assert.throws(() => validarItem({ ...base, categoria_id: true }));
    assert.throws(() => validarId('1e3'));
    assert.throws(() => validarId('0'));
    assert.throws(() => validarItem({}, atual));
});
test('categoria exige nome e rejeita campos desconhecidos', () => {
    assert.deepEqual(validarCategoria({ nome: ' Bebidas ' }), { nome: 'Bebidas' });
    assert.throws(() => validarCategoria({ nome: '' }));
    assert.throws(() => validarCategoria({ nome: 'Bebidas', ativo: false }));
});
test('filtros e paginação são limitados', () => {
    assert.deepEqual(validarFiltros({}), { termo: '', ativo: '', situacao: '', categoria_id: null, pagina: 1, limite: 10 });
    assert.equal(validarFiltros({ situacao: 'BAIXO', ativo: 'true', categoria_id: '2' }).categoria_id, 2);
    for (const filtro of [{ limite: '101' }, { pagina: '-1' }, { termo: ['a'] }, { ativo: 'sim' }, { situacao: 'X' }]) assert.throws(() => validarFiltros(filtro));
});
