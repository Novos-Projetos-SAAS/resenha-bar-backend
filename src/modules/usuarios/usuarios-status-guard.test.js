import test from 'node:test';
import assert from 'node:assert/strict';
import { protegerStatusNaEdicao } from './usuarios-status-guard.js';

function executar(body, autorizado) {
    let avancou = false;
    let status;
    let resposta;
    let verificacoes = 0;
    const middleware = protegerStatusNaEdicao(permissao => {
        assert.equal(permissao, 'usuarios.status');
        return (req, res, next) => {
            verificacoes++;
            return autorizado ? next() : res.status(403).json({ message: 'Acesso negado.' });
        };
    });
    middleware({ body }, {
        status(codigo) { status = codigo; return this; },
        json(dados) { resposta = dados; }
    }, () => { avancou = true; });
    return { avancou, status, resposta, verificacoes };
}

test('edicao sem campo ativo nao exige autorizacao de status', () => {
    assert.deepEqual(executar({ nome: 'Operador' }, false), {
        avancou: true, status: undefined, resposta: undefined, verificacoes: 0
    });
});
test('inativar ou reativar exige autorizacao adicional', () => {
    for (const ativo of [true, false]) {
        assert.equal(executar({ ativo }, false).status, 403);
        assert.equal(executar({ ativo }, false).avancou, false);
        assert.equal(executar({ ativo }, true).avancou, true);
    }
});
test('status nao booleano e rejeitado sem alterar usuario', () => {
    for (const ativo of [null, 'false', 0, {}, []]) {
        const resultado = executar({ ativo }, true);
        assert.equal(resultado.status, 400);
        assert.equal(resultado.avancou, false);
    }
});
