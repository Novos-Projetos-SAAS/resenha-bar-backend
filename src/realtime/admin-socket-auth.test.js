import test from 'node:test';
import assert from 'node:assert/strict';
import { autenticarUsuarioSocket, podeGerenciarSalaAdministrativa, salaUsuario } from './admin-socket-auth.js';

test('autentica token do cookie e deriva a sala do payload', () => {
    const socket = { handshake: { headers: { cookie: 'token=abc' } }, data: {} };
    const usuario = autenticarUsuarioSocket(socket, {
        secret: 'segredo-exclusivo-de-teste',
        verificarJwt: token => ({ id: token === 'abc' ? 7 : 0, exp: Date.now()/1000 + 60 })
    });

    assert.deepEqual(usuario, { id: 7, cargo_id: undefined });
    assert.equal(salaUsuario(7), 'usuario:7');
});

test('autentica token Bearer quando não há cookie', () => {
    const socket = { handshake: { headers: { authorization: 'Bearer def' } }, data: {} };
    const usuario = autenticarUsuarioSocket(socket, {
        secret: 'segredo-exclusivo-de-teste',
        verificarJwt: token => ({ id: token === 'def' ? 9 : 0, cargo_id: 2, exp: Date.now()/1000 + 60 })
    });

    assert.deepEqual(usuario, { id: 9, cargo_id: 2 });
});

test('token inválido não cria identidade administrativa', () => {
    const socket = { handshake: { headers: { cookie: 'token=invalido' } }, data: {} };
    const usuario = autenticarUsuarioSocket(socket, {
        secret: 'segredo-exclusivo-de-teste',
        verificarJwt: () => { throw new Error('jwt'); }
    });

    assert.equal(usuario, null);
    assert.equal(socket.data.usuario, undefined);
});

test('somente usuário autorizado gerencia salas administrativas legítimas', () => {
    assert.equal(podeGerenciarSalaAdministrativa({ data: { usuario: { id: 7 }, permissoes: ['cozinha.fila'] } }, 'cozinha'), true);
    assert.equal(podeGerenciarSalaAdministrativa({ data: { usuario: { id: 7 }, permissoes: ['comandas.listar'] } }, 'comandas'), true);
    assert.equal(podeGerenciarSalaAdministrativa({ data: {} }, 'cozinha'), false);
    assert.equal(podeGerenciarSalaAdministrativa({ data: { usuario: { id: 7 } } }, 'usuario:8'), false);
    assert.equal(podeGerenciarSalaAdministrativa({ data: { usuario: { id: 7 } } }, 'publico:mesa:2'), false);
});

test('socket rejeita segredo ausente ou padrão',()=>{
    for(const secret of ['', 'chave_secreta_padrao'])assert.equal(autenticarUsuarioSocket({handshake:{headers:{cookie:'token=abc'}},data:{}},{secret,verificarJwt:()=>({id:7})}),null);
});

 test('socket rejeita JWT expirado ou sem expiração', () => {
    for (const exp of [undefined, Date.now()/1000 - 1]) {
        const socket = { handshake: { headers: { cookie: 'token=abc' } }, data: {} };
        assert.equal(autenticarUsuarioSocket(socket, {
            secret: 'segredo-de-teste', verificarJwt: () => ({ id: 7, exp })
        }), null);
        assert.equal(socket.data.usuario, undefined);
    }
});
