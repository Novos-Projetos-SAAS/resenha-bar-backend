// A edição de dados não concede autorização para mudar o status da conta.
export function protegerStatusNaEdicao(checkPermission) {
    const exigirStatus = checkPermission('usuarios.status');
    return (req, res, next) => {
        if (!Object.hasOwn(req.body ?? {}, 'ativo')) return next();
        if (typeof req.body.ativo !== 'boolean') {
            return res.status(400).json({ status: 'fail', message: 'Status da conta inválido.' });
        }
        return exigirStatus(req, res, next);
    };
}
