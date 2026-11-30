import rateLimit, { ipKeyGenerator }from "express-rate-limit";

export const limiterGlobal = rateLimit({
    windowMs: 15 * 60 * 1000, // Janela de 15 minutos
    max: 1000, // Limite de 1000 requisições por IP a cada 15 minutos
    message: {
        status: 'fail',
        message: 'Muitas requisições feitas a partir deste IP. Por favor, tente novamente mais tarde.'
    },
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req,res) => {
        if (req.usuario?.id) {
            return `user_${req.usuario.id}`;
        }
        // 🟢 Se for anônimo, usa a função segura da biblioteca em vez de "req.ip" direto
        return ipKeyGenerator(req, res);
    }
});

export const limiterLogin = rateLimit({
    windowMs: 15 * 60 * 1000, // Janela de 10
    max: 30, // Limite de 100 requisições por IP a cada 10 minutos
    message: {
        status: 'fail',
        message: 'Muitas tentativas de login. Por segurança, aguarde 15 minutos antes de tentar novamente.'
    },
    standardHeaders: true,
    legacyHeaders: false,
});
