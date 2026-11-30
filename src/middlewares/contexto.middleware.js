export default function injetarContexto(req, res, next) {
    // Monta a "maletinha" uma única vez e pendura no próprio req
    req.contexto = {
        reqMethod: req.method,
        reqUrl: req.originalUrl,
        ip: req.ip,
        userAgent: req.headers['user-agent']
    };
    
    next();
}