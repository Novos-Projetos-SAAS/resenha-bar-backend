// const LAN_ORIGIN_PADRAO = 'http://10.0.0.5:3000';
// const ORIGEM_LAN_PRIVADA = /^http:\/\/(?:(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3})|(?:192\.168\.\d{1,3}\.\d{1,3})|(?:172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})):3000$/;
// const ORIGEM_TRYCLOUDFLARE = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i;

export function obterOrigensPermitidas(env = process.env) {
    const configuradas = env.ALLOWED_ORIGINS
        ? env.ALLOWED_ORIGINS.split(',').map((origem) => origem.trim()).filter(Boolean)
        : [env.FRONTEND_URL || 'http://localhost:3000'];

    if (env.NODE_ENV !== 'production') {
        configuradas.push(
            'http://localhost:3000',
            'http://127.0.0.1:3000',
            env.DEV_LAN_ORIGIN
            // ORIGEM_LAN_PRIVADA,
            // ORIGEM_TRYCLOUDFLARE
        );
    }

    return [...new Set(configuradas)];
}

export function obterFrontendPublico(env = process.env) {
    if (env.NODE_ENV !== 'production') {
        return env.DEV_PUBLIC_FRONTEND_URL || env.DEV_LAN_FRONTEND_URL || env.DEV_LAN_ORIGIN || LAN_ORIGIN_PADRAO;
    }

    return env.FRONTEND_URL;
}
