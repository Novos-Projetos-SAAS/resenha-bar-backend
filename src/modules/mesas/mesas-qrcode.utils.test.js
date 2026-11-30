import test from 'node:test';
import assert from 'node:assert/strict';
import { montarPayloadQrCode } from './mesas-qrcode.utils.js';

test('monta o payload do QR incluindo o nome configurado do estabelecimento', () => {
    const payload = montarPayloadQrCode({ numero: 7, urlLink: 'https://app.test/cardapio?token=abc', imagem: 'data:image/png;base64,123', nomeEstabelecimento: '  Resenha Espetos  ' });
    assert.deepEqual(payload, { numero: 7, estabelecimento: 'Resenha Espetos', url_link: 'https://app.test/cardapio?token=abc', imagem: 'data:image/png;base64,123' });
});

test('mantém fallback seguro quando ainda não há nome de estabelecimento', () => {
    const payload = montarPayloadQrCode({ numero: 1, urlLink: 'url', imagem: 'img', nomeEstabelecimento: null });
    assert.equal(payload.estabelecimento, 'Estabelecimento');
});
