import test from 'node:test';
import assert from 'node:assert/strict';
import { validarCredenciais } from './login-validacao.js';

const ativo = { ativo: true, cargo_ativo: true, senha_hash: 'hash' };
const comparar = async senha => senha === 'correta';

test('credenciais incorretas não revelam se a conta está inativa', async () => {
    await assert.rejects(validarCredenciais(null, 'correta', comparar), { statusCode: 401 });
    await assert.rejects(validarCredenciais({ ...ativo, ativo: false }, 'errada', comparar), { statusCode: 401 });
});
test('senha correta de usuário inativo recebe mensagem específica', async () => {
    await assert.rejects(validarCredenciais({ ...ativo, ativo: false }, 'correta', comparar), { statusCode: 403, message: /conta está inativa/ });
    await assert.rejects(validarCredenciais({ ...ativo, deletado_em: new Date() }, 'correta', comparar), { statusCode: 403 });
});
test('cargo inativo impede login mesmo com senha correta', async () => {
    await assert.rejects(validarCredenciais({ ...ativo, cargo_ativo: false }, 'correta', comparar), { statusCode: 403, message: /cargo está inativo/ });
    await assert.rejects(validarCredenciais({ ...ativo, cargo_deletado_em: new Date() }, 'correta', comparar), { statusCode: 403 });
});
test('usuário e cargo ativos com senha correta são aceitos', async () => {
    await validarCredenciais(ativo, 'correta', comparar);
});
