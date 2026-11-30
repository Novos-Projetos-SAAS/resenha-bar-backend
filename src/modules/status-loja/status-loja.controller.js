import statusLojaService from "./status-loja.service.js";
import { getIO } from "../../socket.js";

class StatusLojaController {

    /**
     * Consulta pública usada pelo cardápio para informar se pedidos estão liberados.
     */
    async buscarPublico(req, res, next) {
        try {
            const status = await statusLojaService.buscarPublico();

            return res.status(200).json({
                status: 'success',
                data: { status }
            });
        } catch (error) {
            next(error);
        }
    }

    /**
     * Consulta administrativa com dados de auditoria da última alteração.
     */
    async buscarConfiguracoes(req, res, next) {
        try {
            const status = await statusLojaService.buscarConfiguracoes();

            return res.status(200).json({
                status: 'success',
                data: { status }
            });
        } catch (error) {
            next(error);
        }
    }

    async alterarStatus(req, res, next) {
        try {
            const { esta_aberta, motivo } = req.body;

            if (typeof esta_aberta !== 'boolean') {
                return res.status(400).json({
                    status: 'error',
                    message: 'O campo "esta_aberta" é obrigatório e deve ser booleano.'
                });
            }

            if (motivo && typeof motivo !== 'string') {
                return res.status(400).json({
                    status: 'error',
                    message: 'O motivo do fechamento deve ser um texto.'
                });
            }

            if (motivo?.trim().length > 255) {
                return res.status(400).json({
                    status: 'error',
                    message: 'O motivo do fechamento deve possuir no máximo 255 caracteres.'
                });
            }

            req.contexto.usuarioId = req.usuario?.id;

            const novoStatus = await statusLojaService.alterarStatus(
                { esta_aberta, motivo },
                req.contexto
            );

            // O evento atualiza clientes conectados sem alterar a regra de persistência no banco.
            try {
                getIO().emit('estabelecimento:status-alterado', {
                    esta_aberta: novoStatus.esta_aberta,
                    status: novoStatus.status,
                    atualizado_em: novoStatus.atualizado_em
                });
            } catch {
                // A alteração permanece válida mesmo se o Socket.IO não estiver disponível.
            }

            return res.status(200).json({
                status: 'success',
                message: `Estabelecimento ${esta_aberta ? 'aberto' : 'fechado'} com sucesso.`,
                data: { status: novoStatus }
            });
        } catch (error) {
            next(error);
        }
    }
}

export default new StatusLojaController();
