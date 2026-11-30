import metodosPagamentoService from './metodos-pagamento.service.js';

class MetodosPagamentoController {
    async criar(req, res, next) {
        try {
            const { nome } = req.body;

            if (!nome) {
                return res.status(400).json({ status: 'error', message: 'O nome do método de pagamento é obrigatório.' });
            }

            req.contexto.usuarioId = req.usuario?.id;
            const metodo = await metodosPagamentoService.criar({ nome }, req.contexto);

            return res.status(201).json({ status: 'success', message: 'Método criado com sucesso.', data: { metodo } });
        } catch (error) {
            next(error);
        }
    }

    async listarTodos(req, res, next) {
        try {
            const { termo, ativo, pagina, limite } = req.query;

            // Formata os dados vindos da URL (Query Params)
            const filtros = {
                termo: termo ? termo.trim() : undefined,
                pagina: pagina ? parseInt(pagina, 10) : 1,
                limite: limite ? parseInt(limite, 10) : 10,
            };

            // Conversão de string para booleano
            if (ativo === 'true') filtros.ativo = true;
            if (ativo === 'false') filtros.ativo = false;

            const resultado = await metodosPagamentoService.listarTodos(filtros);

            return res.status(200).json({ 
                status: 'success', 
                data: resultado // O resultado agora devolve o array "metodos" e o objeto "paginacao"
            });
        } catch (error) {
            next(error);
        }
    }

    async listarPorId(req, res, next) {
        try {
            const { id } = req.params;
            const metodo = await metodosPagamentoService.listarPorId(id);

            return res.status(200).json({
                status: 'success',
                data: { metodo }
            });
        } catch (error) {
            next(error);
        }
    }

    async editar(req, res, next) {
        try {
            const { id } = req.params;
            const { nome } = req.body;

            if (!nome) {
                return res.status(400).json({ status: 'error', message: 'Nenhum dado fornecido para atualização.' });
            }

            req.contexto.usuarioId = req.usuario?.id;
            const metodo = await metodosPagamentoService.editar(id, { nome }, req.contexto);

            return res.status(200).json({ status: 'success', message: 'Método atualizado com sucesso.', data: { metodo } });
        } catch (error) {
            next(error);
        }
    }

    async inativar(req, res, next) {
        try {
            const { id } = req.params;
            req.contexto.usuarioId = req.usuario?.id;

            await metodosPagamentoService.inativar(id, req.contexto);
            return res.status(200).json({ status: 'success', message: 'Método inativado com sucesso.' });
        } catch (error) {
            next(error);
        }
    }

    async reativar(req, res, next) {
        try {
            const { id } = req.params;
            req.contexto.usuarioId = req.usuario?.id;

            await metodosPagamentoService.reativar(id, req.contexto);
            return res.status(200).json({ status: 'success', message: 'Método reativado com sucesso.' });
        } catch (error) {
            next(error);
        }
    }
}

export default new MetodosPagamentoController();