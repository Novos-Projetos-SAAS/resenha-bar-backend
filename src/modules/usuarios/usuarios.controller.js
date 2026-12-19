import usuariosService from './usuarios.service.js';
import { isValidEmail, isValidPassword } from '../../utils/validators.utils.js';
import lancarErro from '../../utils/error.utils.js';

class UsuariosController {

    async listarTodos(req, res, next) {
        try {
            const {
                termo, 
                ativo,
                pagina, 
                limite
            } = req.query;

            const filtros = {
                termo: termo ? termo.trim() : undefined,
                pagina: pagina ? parseInt(pagina, 10) : 1,
                limite: limite ? parseInt(limite, 10) : 10,
            }
            
            // O 'ativo' vem como a palavra "true" ou "false" da URL
            if (ativo === 'true') filtros.ativo = true;
            if (ativo === 'false') filtros.ativo = false;

            const resultado = await usuariosService.listarTodos(filtros);

            return res.status(200).json({
                status: 'success',
                message: 'Usuários listados com sucesso.',
                data: resultado
            });

        } catch (error) {
            next(error);
        }
    }

    async listarPorId(req, res, next) {
        try {
            const usuarioId = req.params.id;

            const usuario = await usuariosService.listarPorId({ usuarioId });

            return res.status(200).json({
                status: 'success',
                message: 'Usuário encontrado com sucesso.',
                data: { usuario }
            }); 

        } catch (error) {
            next(error);
        }
    }

    async criar(req, res, next) {
        try {
            const {
                nome,
                email,
                senha,
                cargo_id
            } = req.body;

            if (!nome || !email || !senha || !cargo_id) {
                lancarErro('Preencha todos os campos corretamente', 400);
            }

            if (!isValidEmail(email)) {
                lancarErro('Email inválido', 400);
            }

            if (!isValidPassword(senha)) {
                lancarErro('Senha inválida', 400);
            }

            const usuario = await usuariosService.criar({
                nome: nome.trim(),
                email: email.toLowerCase().trim(),
                senha,
                cargo_id
            }, req.contexto);

            return res.status(201).json({
                status: 'success',
                message: 'Usuário criado com sucesso',
                data: usuario
            });
        } catch (error) {
            next(error);
        }
    }

    async editar(req, res, next) {
        try {
            const usuarioId = req.params.id;
            const {
                nome,
                email,
                senha,
                cargo_id,
                ativo
            } = req.body;

            // MELHORIA 1: Impede que a rota bata no banco se não vier nada para atualizar
            if (!nome && !email && !senha && !cargo_id && ativo === undefined) {
                return res.status(400).json({
                    status: 'error',
                    message: 'Nenhum dado foi enviado para atualização.'
                });
            }

            const usuario = await usuariosService.editar({
                nome: nome?.trim(),
                email: email?.toLowerCase().trim(),
                senha,
                cargo_id,
                ativo
            }, usuarioId, { ...req.contexto, usuarioId: req.usuario.id });

            return res.status(200).json({
                status: 'success',
                message: 'Usuário atualizado com sucesso.',
                data: { usuario } // MELHORIA 2: Chaves adicionadas para manter o padrão
            });
        } catch (error) {
            next(error);
        }
    }

    async inativar(req, res, next) { 

        try {
            
            const usuario = await usuariosService.alterarStatus(req.params.id, false, { ...req.contexto, usuarioId: req.usuario.id });

            return res.status(200).json({
                status: 'success',
                message: 'Usuário inativado com sucesso.',
                data: { usuario }
            });

        } catch (error) {
            next(error);
        }
    }

    async reativar(req, res, next) { 

        try {
            const usuario = await usuariosService.alterarStatus(req.params.id, true, { ...req.contexto, usuarioId: req.usuario.id });

            return res.status(200).json({
                status: 'success',
                message: 'Usuário reativado com sucesso.',
                data: { usuario }
            });
        } catch (error) {
            next(error);
        }
    }
}


export default new UsuariosController();