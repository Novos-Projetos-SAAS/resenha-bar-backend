import jwt from 'jsonwebtoken';
import lancarErro from '../utils/error.utils.js';

export default function verificarToken(req, res, next) {
    try {
        let token = req.cookies?.token;
        
        if (!token && req.headers.authorization) {
            token = req.headers.authorization.split(' ')[1]; // Suporte a "Bearer " para o Bruno/Insomnia
        }

        if (!token) {
            lancarErro('Acesso não autorizado. Token ausente.', 401);
        }

        // Descriptografa o token
        const payload = jwt.verify(token, process.env.JWT_SECRET || 'chave_secreta_padrao');

        // 🟢 A MUDANÇA ESTÁ AQUI: Criamos um objeto "usuario" dentro do req
        req.usuario = {
            id: payload.id,
            cargo_id: payload.cargo_id
        };

        next(); // Pode seguir!
    } catch (error) {
        next(lancarErro('Sessão expirada ou token inválido.', 401));
    }
}