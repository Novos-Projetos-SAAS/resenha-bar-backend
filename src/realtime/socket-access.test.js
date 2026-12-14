import test from 'node:test';
import assert from 'node:assert/strict';
import { permissaoSala, podeAcessarSala, sessaoPublicaValida, correspondeInvalidacao } from './socket-access.js';

test('salas exigem permissões distintas e não aceitam salas arbitrárias', () => {
    const operador = { id: 2, cargo_id: 2, cargo_nome: 'Garçom' };
    assert.equal(podeAcessarSala(operador, ['cozinha.fila'], 'cozinha'), true);
    assert.equal(podeAcessarSala(operador, ['cozinha.fila'], 'comandas'), false);
    assert.equal(podeAcessarSala(operador, ['comandas.listar'], 'comandas'), true);
    assert.equal(podeAcessarSala(operador, ['mesas.listar'], 'mesas'), true);
    assert.equal(podeAcessarSala(operador, [], 'mesas'), false);
    assert.equal(podeAcessarSala(null, ['mesas.listar'], 'mesas'), false);
    assert.equal(permissaoSala('__proto__'), null);
    assert.equal(permissaoSala(['mesas']), null);
    assert.equal(permissaoSala(null), null);
    assert.equal(permissaoSala('usuario:1'), null);
});

test('administrador tem acesso às salas previstas, não a salas privadas arbitrárias', () => {
    const admin = { id: 1, cargo_id: 1 };
    for (const sala of ['cozinha', 'comandas', 'mesas']) assert.equal(podeAcessarSala(admin, [], sala), true);
    for (const sala of ['usuario:2', 'publico:mesa:2', 'garcom']) assert.equal(podeAcessarSala(admin, [], sala), false);
});

test('sessão pública exige QR válido, expiração e participante ativo quando vinculada', () => {
    const agora = 1000;
    const base = { qr_token: 'qr', qr_token_hash: 'hash', expira_em: new Date(2000) };
    assert.equal(sessaoPublicaValida(base, 'hash', agora), true);
    assert.equal(sessaoPublicaValida(base, 'outro', agora), false);
    assert.equal(sessaoPublicaValida(base, 'hash', 2000), false);
    assert.equal(sessaoPublicaValida({ ...base, revogado_em: new Date(900) }, 'hash', agora), false);
    assert.equal(sessaoPublicaValida({ ...base, mesa_deletado_em: new Date(900) }, 'hash', agora), false);
    assert.equal(sessaoPublicaValida({ ...base, expira_em: 'inválido' }, 'hash', agora), false);
    const vinculada = { ...base, comanda_id: 4, comanda_status: 'Aberta', participante_ativo: true, participante_comanda_id: 4 };
    assert.equal(sessaoPublicaValida(vinculada, 'hash', agora), true);
    assert.equal(sessaoPublicaValida({ ...vinculada, comanda_status: 'Paga' }, 'hash', agora), false);
    assert.equal(sessaoPublicaValida({ ...vinculada, participante_ativo: false }, 'hash', agora), false);
    assert.equal(sessaoPublicaValida({ ...vinculada, participante_comanda_id: 5 }, 'hash', agora), false);
});

test('invalidação seleciona usuário, cargo ou mesa sem atingir sessões alheias', () => {
    const dados = { usuario: { id: 7, cargo_id: 2 }, sessaoPublica: { mesa_id: 3 } };
    assert.equal(correspondeInvalidacao(dados, { usuarioId: '7' }), true);
    assert.equal(correspondeInvalidacao(dados, { usuarioId: 8 }), false);
    assert.equal(correspondeInvalidacao(dados, { cargoId: 2 }), true);
    assert.equal(correspondeInvalidacao(dados, { cargoId: 3 }), false);
    assert.equal(correspondeInvalidacao({ ...dados, adminEmValidacao: true }, { cargoId: 3 }), true);
    assert.equal(correspondeInvalidacao(dados, { mesaId: 3 }), true);
    assert.equal(correspondeInvalidacao(dados, { mesaId: 4 }), false);
    assert.equal(correspondeInvalidacao({}, { usuarioId: 7 }), false);
    assert.equal(correspondeInvalidacao({ usuarioIdAutenticado: 7 }, { usuarioId: 7 }), true);
    assert.equal(correspondeInvalidacao({ adminEmValidacao: true }, { cargoId: 2 }), true);
});
