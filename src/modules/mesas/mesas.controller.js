import { getIO } from '../../socket.js';
import mesasService from './mesas.service.js';
import dadosEmpresaService from '../dados-empresa/dados-empresa.service.js';
import { montarPayloadQrCode } from './mesas-qrcode.utils.js';

function notificarMesas() {
    try { getIO().to('mesas').emit('mesas_lista_atualizada'); }
    catch { /* A alteração já foi confirmada pela API. */ }
}

import { invalidarSockets } from '../../realtime/socket-invalidation.js';

const STATUS_PERMITIDOS = ['Livre', 'Ocupada', 'Fechando', 'Inativa'];

/**
 * Garante que o contexto de auditoria exista antes de qualquer alteração.
 * A função fica fora da classe porque os handlers são entregues diretamente ao Express.
 */
const prepararContexto = (req) => {
    if (!req.contexto) req.contexto = {};
    req.contexto.usuarioId = req.usuario?.id;
    return req.contexto;
};

/**
 * Controller HTTP do módulo de mesas.
 * Valida entradas simples e delega regras de negócio ao service.
 */
class MesasController {

    // POST /mesas
    async criar(req, res, next) {
        try {
            const { numero } = req.body;

            if (!Number.isInteger(numero) || numero <= 0) {
                return res.status(400).json({
                    status: 'error',
                    message: 'O número da mesa é obrigatório e deve ser um número inteiro maior que zero.'
                });
            }

            const mesa = await mesasService.criar(
                { numero },
                prepararContexto(req)
            );

            notificarMesas();
            return res.status(201).json({
                status: 'success',
                message: 'Mesa criada com sucesso.',
                data: { mesa }
            });
        } catch (error) {
            next(error);
        }
    }

    // GET /mesas/:id/qrcode
    async obterQrCode(req, res, next) {
        try {
            const [dadosQrCode, empresa] = await Promise.all([
                mesasService.gerarImagemQrCode(req.params.id),
                dadosEmpresaService.buscar()
            ]);

            const payloadQrCode = montarPayloadQrCode({
                numero: dadosQrCode.numero,
                urlLink: dadosQrCode.url_link,
                imagem: dadosQrCode.imagem,
                nomeEstabelecimento: empresa?.nome
            });

            return res.status(200).json({
                status: 'success',
                data: payloadQrCode
            });
        } catch (error) {
            next(error);
        }
    }

    // GET /mesas
    async listar(req, res, next) {
        try {
            const { status, situacao, termo, pagina, limite } = req.query;

            const filtros = {
                status: status ? status.trim() : undefined,
                situacao: situacao ? situacao.trim().toLowerCase() : 'ativas',
                termo: termo ? termo.trim() : '',
                pagina: pagina ? parseInt(pagina, 10) : 1,
                limite: limite ? parseInt(limite, 10) : 24
            };

            const resultado = await mesasService.listarTodos(filtros);

            return res.status(200).json({
                status: 'success',
                data: resultado
            });
        } catch (error) {
            next(error);
        }
    }

    // GET /mesas/:id
    async buscarPorId(req, res, next) {
        try {
            const mesa = await mesasService.listarPorId(req.params.id);

            return res.status(200).json({
                status: 'success',
                data: { mesa }
            });
        } catch (error) {
            next(error);
        }
    }

    // PATCH /mesas/:id — altera somente o número cadastral.
    async editar(req, res, next) {
        try {
            const { numero } = req.body;

            if (!Number.isInteger(numero) || numero <= 0) {
                return res.status(400).json({
                    status: 'error',
                    message: 'O número da mesa deve ser um número inteiro maior que zero.'
                });
            }

            const mesa = await mesasService.editar(
                req.params.id,
                { numero },
                prepararContexto(req)
            );

            notificarMesas();
            return res.status(200).json({
                status: 'success',
                message: 'Mesa atualizada com sucesso.',
                data: { mesa }
            });
        } catch (error) {
            next(error);
        }
    }

    // PATCH /mesas/:id/cliente — altera o nome na comanda atualmente aberta.
    async atualizarCliente(req, res, next) {
        try {
            const { cliente_nome } = req.body;

            if (cliente_nome !== null && cliente_nome !== undefined && typeof cliente_nome !== 'string') {
                return res.status(400).json({
                    status: 'error',
                    message: 'O nome do cliente deve ser um texto.'
                });
            }

            const nomeTratado = typeof cliente_nome === 'string'
                ? cliente_nome.trim()
                : '';

            if (nomeTratado.length > 100) {
                return res.status(400).json({
                    status: 'error',
                    message: 'O nome do cliente deve possuir no máximo 100 caracteres.'
                });
            }

            const mesa = await mesasService.atualizarCliente(
                req.params.id,
                nomeTratado || null,
                prepararContexto(req)
            );

            notificarMesas();
            return res.status(200).json({
                status: 'success',
                message: 'Nome do cliente atualizado com sucesso.',
                data: { mesa }
            });
        } catch (error) {
            next(error);
        }
    }

    // PATCH /mesas/:id/zerar-cronometro — registra uma nova interação manual.
    async zerarCronometro(req, res, next) {
        try {
            const mesa = await mesasService.zerarCronometro(
                req.params.id,
                prepararContexto(req)
            );

            notificarMesas();
            return res.status(200).json({
                status: 'success',
                message: 'Cronômetro da mesa reiniciado com sucesso.',
                data: { mesa }
            });
        } catch (error) {
            next(error);
        }
    }

    // PATCH /mesas/:id/status — altera status operacional ou ativa/inativa a mesa.
    async alterarStatus(req, res, next) {
        try {
            const { status } = req.body;

            if (!STATUS_PERMITIDOS.includes(status)) {
                return res.status(400).json({
                    status: 'error',
                    message: `Status inválido. Utilize: ${STATUS_PERMITIDOS.join(', ')}.`
                });
            }

            const mesa = await mesasService.alterarStatus(
                req.params.id,
                status,
                prepararContexto(req)
            );

            if (status === 'Inativa') invalidarSockets({ mesaId: req.params.id });
            notificarMesas();
            return res.status(200).json({
                status: 'success',
                message: 'Status da mesa atualizado com sucesso.',
                data: { mesa }
            });
        } catch (error) {
            next(error);
        }
    }

    // PATCH /mesas/:id/inativar
    async inativar(req, res, next) {
        try {
            await mesasService.inativar(
                req.params.id,
                prepararContexto(req)
            );

            invalidarSockets({ mesaId: req.params.id });
            notificarMesas();
            return res.status(200).json({
                status: 'success',
                message: 'Mesa inativada com sucesso.'
            });
        } catch (error) {
            next(error);
        }
    }

    // PATCH /mesas/:id/reativar
    async reativar(req, res, next) {
        try {
            await mesasService.reativar(
                req.params.id,
                prepararContexto(req)
            );

            notificarMesas();
            return res.status(200).json({
                status: 'success',
                message: 'Mesa reativada com sucesso.'
            });
        } catch (error) {
            next(error);
        }
    }
}

export default new MesasController();
