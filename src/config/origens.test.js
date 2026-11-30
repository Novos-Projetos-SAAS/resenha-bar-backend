import test from 'node:test';
import assert from 'node:assert/strict';
import { obterOrigensPermitidas } from './origens.js';

test('usa ALLOWED_ORIGINS configurado por ambiente', () => {
    assert.deepEqual(
        obterOrigensPermitidas({
            ALLOWED_ORIGINS: 'https://app.exemplo.com, https://admin.exemplo.com'
        }),
        ['https://app.exemplo.com', 'https://admin.exemplo.com']
    );
});

test('usa FRONTEND_URL quando ALLOWED_ORIGINS não foi informado', () => {
    assert.deepEqual(
        obterOrigensPermitidas({ FRONTEND_URL: 'https://app.exemplo.com' }),
        ['https://app.exemplo.com']
    );
});

test('não libera origem implícita quando ambiente não está configurado', () => {
    assert.deepEqual(obterOrigensPermitidas({}), []);
});
