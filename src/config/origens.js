export function obterOrigensPermitidas(env = process.env) {
    const origemConfigurada = env.ALLOWED_ORIGINS || env.FRONTEND_URL || '';

    return [...new Set(
        origemConfigurada
            .split(',')
            .map((origem) => origem.trim())
            .filter(Boolean)
    )];
}
