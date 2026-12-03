import jwt from 'jsonwebtoken';

export default async function verificarToken(req,res,next) {
    const secret=process.env.JWT_SECRET;
    if(!secret || secret==='chave_secreta_padrao')return next(Object.assign(new Error('Autenticação não configurada.'),{statusCode:503}));
    let payload;
    try{
        const bearer=String(req.headers.authorization||'').match(/^Bearer\s+(\S+)$/i)?.[1];
        const token=req.cookies?.token||bearer;
        if(!token)throw new Error('Token ausente');
        payload=jwt.verify(token,secret,{algorithms:['HS256']});
        if(!Number.isSafeInteger(Number(payload?.id))||Number(payload.id)<=0)throw new Error('Identidade inválida');
    }catch{return next(Object.assign(new Error('Sessão expirada ou token inválido.'),{statusCode:401}));}
    try{
        const { default: connection } = await import('../database/connection.js');
        const usuario=await connection('usuarios as u').join('cargos as c','u.cargo_id','c.id')
            .where('u.id',Number(payload.id)).where('u.ativo',true).whereNull('u.deletado_em')
            .where('c.ativo',true).whereNull('c.deletado_em').select('u.id','u.cargo_id','c.nome as cargo_nome').first();
        if(!usuario)return next(Object.assign(new Error('Usuário ou cargo inativo.'),{statusCode:401}));
        req.usuario=usuario;
        return next();
    }catch(error){return next(error);}
}
