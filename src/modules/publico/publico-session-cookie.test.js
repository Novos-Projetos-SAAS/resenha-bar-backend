import test from 'node:test';
import assert from 'node:assert/strict';

const modulo = await import('./publico-session-cookie.js').catch(() => ({}));
const {
    PUBLIC_SESSION_COOKIE,
    obterTokenSessaoRequest,
    opcoesCookieSessao,
    reiniciarCookieSessaoPublica,
    impedirCachePublico
} = modulo;

test('expõe contrato de cookie da sessão pública', () => {
    assert.equal(PUBLIC_SESSION_COOKIE, 'lanchonete_public_session');
    assert.equal(typeof obterTokenSessaoRequest, 'function');
    assert.equal(typeof opcoesCookieSessao, 'function');
    assert.equal(typeof reiniciarCookieSessaoPublica, 'function');
});

test('sessão pública aceita somente cookie HttpOnly e ignora header legado', () => {
    const reqComCookie = {
        cookies: { lanchonete_public_session: 'cookie-token' },
        get(nome) {
            return nome === 'X-Session-Token' ? 'header-token' : undefined;
        }
    };

    const reqSomenteHeader = {
        cookies: {},
        get(nome) {
            return nome === 'X-Session-Token' ? 'header-token' : undefined;
        }
    };

    assert.equal(obterTokenSessaoRequest(reqComCookie), 'cookie-token');
    assert.equal(obterTokenSessaoRequest(reqSomenteHeader), null);
});

test('cookie usa Secure em HTTPS e SameSite Lax', () => {
    const req = {
        secure: false,
        get(nome) {
            return nome === 'x-forwarded-proto' ? 'https' : undefined;
        }
    };

    assert.deepEqual(opcoesCookieSessao(req), {
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 86400000
    });
});

test('nova leitura de QR limpa o cookie de sessão pública anterior', () => {
    const chamadas = [];
    const req = {
        secure: false,
        get() {
            return undefined;
        }
    };
    const res = {
        clearCookie(nome, opcoes) {
            chamadas.push({ nome, opcoes });
        }
    };

    reiniciarCookieSessaoPublica(res, req);

    assert.equal(chamadas.length, 1);
    assert.equal(chamadas[0].nome, PUBLIC_SESSION_COOKIE);
    assert.deepEqual(chamadas[0].opcoes, {
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
        path: '/'
    });
});

test('respostas públicas sensíveis à sessão não podem ser armazenadas em cache', () => {
    assert.equal(typeof impedirCachePublico, 'function');
    if (typeof impedirCachePublico !== 'function') return;

    const headers = new Map();
    let proximoChamado = false;
    const res = {
        set(nome, valor) {
            headers.set(nome, valor);
            return this;
        }
    };

    impedirCachePublico({}, res, () => {
        proximoChamado = true;
    });

    assert.match(headers.get('Cache-Control') || '', /no-store/);
    assert.equal(headers.get('Pragma'), 'no-cache');
    assert.equal(headers.get('Expires'), '0');
    assert.equal(proximoChamado, true);
});
