export const PUBLIC_SESSION_COOKIE = 'lanchonete_public_session';
const DURACAO_COOKIE_MS = 24 * 60 * 60 * 1000;

export function impedirCachePublico(req, res, next) {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');

    return next();
}

export function obterTokenSessaoRequest(req) {
    const cookieToken = req?.cookies?.[PUBLIC_SESSION_COOKIE];

    return typeof cookieToken === 'string' && cookieToken.trim()
        ? cookieToken.trim()
        : null;
}

export function opcoesCookieSessao(req) {
    const protocoloEncaminhado = String(req?.get?.('x-forwarded-proto') || '')
        .split(',')[0]
        .trim()
        .toLowerCase();

    const secure = Boolean(req?.secure || protocoloEncaminhado === 'https');

    return {
        httpOnly: true,
        secure,
        sameSite: 'lax',
        path: '/',
        maxAge: DURACAO_COOKIE_MS
    };
}

export function definirCookieSessao(res, req, token) {
    res.cookie(PUBLIC_SESSION_COOKIE, token, opcoesCookieSessao(req));
}

export function limparCookieSessao(res, req) {
    const { maxAge, ...opcoes } = opcoesCookieSessao(req);
    res.clearCookie(PUBLIC_SESSION_COOKIE, opcoes);
}

export function reiniciarCookieSessaoPublica(res, req) {
    limparCookieSessao(res, req);
}
