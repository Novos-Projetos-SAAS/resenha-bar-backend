import connection from '../../database/connection.js';
import lancarErro from '../../utils/error.utils.js';
import crypto from 'crypto';
import QRCode from 'qrcode';

// Status que representam uma comanda ainda vinculada à mesa.
const STATUS_COMANDA_ATIVA = ['Aberta', 'Aguardando Pagamento'];

/**
 * Retorna o maior timestamp válido recebido.
 * A função permite comparar pedido, abertura e reinício manual do cronômetro.
 */
function obterTimestampMaisRecente(...datas) {
    const timestamps = datas
        .filter(Boolean)
        .map((data) => new Date(data).getTime())
        .filter(Number.isFinite);

    return timestamps.length ? Math.max(...timestamps) : null;
}

/**
 * Camada de regras de negócio e acesso ao banco para mesas.
 * Toda alteração sensível utiliza transação e registra auditoria.
 */
class MesasService {
    // Localiza a comanda ativa mais recente da mesa.
    async buscarComandaAtiva(mesaId, executor = connection) {
        return executor('comandas')
            .where('mesa_id', mesaId)
            .whereIn('status', STATUS_COMANDA_ATIVA)
            .whereNull('deletado_em')
            .orderBy('criado_em', 'desc')
            .first();
    }

    // Cria uma mesa e gera o token usado no QR Code.
    async criar({ numero }, contextoReq) {
        const trx = await connection.transaction();

        try {
            const mesaExistente = await trx('mesas')
                .where('numero', numero)
                .first();

            if (mesaExistente) {
                lancarErro(`A mesa de número ${numero} já está cadastrada.`, 400);
            }

            const [novaMesa] = await trx('mesas')
                .insert({
                    numero,
                    qr_token: crypto.randomUUID()
                })
                .returning('*');

            await trx('logs').insert({
                tipo: 'ACAO',
                usuario_id: contextoReq.usuarioId,
                metodo: contextoReq.reqMethod,
                endpoint: contextoReq.reqUrl,
                acao: 'MESAS.CRIAR',
                descricao: `Mesa criada: ${novaMesa.id} - Número ${numero}`,
                payload: JSON.stringify({
                    dados_inseridos: { numero },
                    contexto: {
                        ip: contextoReq.ip,
                        user_agent: contextoReq.userAgent
                    }
                })
            });

            await trx.commit();
            return novaMesa;
        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }

    // Gera a URL pública do cardápio e a converte para imagem Base64.
    async gerarImagemQrCode(id) {
        const mesa = await connection('mesas').where({ id }).first();

        if (!mesa) lancarErro('Mesa não encontrada.', 404);
        if (!mesa.qr_token) lancarErro('Esta mesa não possui um QR Token gerado.', 400);

        const baseUrl = process.env.FRONTEND_URL;

        if (!baseUrl) {
            lancarErro('A variável FRONTEND_URL não está configurada no servidor.', 500);
        }

        const urlAutoatendimento = `${baseUrl}/cardapio?token=${mesa.qr_token}`;
        const imagemBase64 = await QRCode.toDataURL(urlAutoatendimento, {
            width: 300,
            margin: 2
        });

        return {
            numero: mesa.numero,
            url_link: urlAutoatendimento,
            imagem: imagemBase64
        };
    }

    /**
     * Junta mesas, comandas e estatísticas dos pedidos sem executar uma consulta por card.
     * O cronômetro usa a atividade mais recente entre pedido, abertura e reinício manual.
     */
    async enriquecerMesas(mesas) {
        if (!mesas.length) return [];

        const mesaIds = mesas.map((mesa) => mesa.id);

        const comandasAtivas = await connection('comandas as c')
            .select(
                'c.id',
                'c.mesa_id',
                'c.cliente_nome',
                'c.status',
                'c.valor_total',
                'c.criado_em',
                'c.atualizado_em',
                'c.ultima_interacao_em'
            )
            .whereIn('c.mesa_id', mesaIds)
            .whereIn('c.status', STATUS_COMANDA_ATIVA)
            .whereNull('c.deletado_em')
            .orderBy('c.criado_em', 'desc');

        const comandaPorMesa = new Map();

        for (const comanda of comandasAtivas) {
            if (!comandaPorMesa.has(comanda.mesa_id)) {
                comandaPorMesa.set(comanda.mesa_id, comanda);
            }
        }

        const comandaIds = [...comandaPorMesa.values()].map((comanda) => comanda.id);
        const estatisticasPorComanda = new Map();

        if (comandaIds.length) {
            const estatisticas = await connection('itens_comanda')
                .select('comanda_id')
                .max('criado_em as ultimo_pedido_em')
                .sum('quantidade as total_itens')
                .whereIn('comanda_id', comandaIds)
                .whereNull('deletado_em')
                .groupBy('comanda_id');

            for (const estatistica of estatisticas) {
                estatisticasPorComanda.set(estatistica.comanda_id, estatistica);
            }
        }

        const agora = Date.now();

        return mesas.map((mesa) => {
            const comanda = comandaPorMesa.get(mesa.id) || null;
            const estatistica = comanda ? estatisticasPorComanda.get(comanda.id) : null;
            const ultimoPedidoEm = estatistica?.ultimo_pedido_em || null;

            const referenciaTimestamp = comanda
                ? obterTimestampMaisRecente(
                    ultimoPedidoEm,
                    comanda.ultima_interacao_em,
                    comanda.criado_em
                )
                : null;

            const referenciaAtividade = referenciaTimestamp
                ? new Date(referenciaTimestamp)
                : null;

            const minutosSemPedido = referenciaTimestamp
                ? Math.max(0, Math.floor((agora - referenciaTimestamp) / 60000))
                : null;

            const ativo = mesa.deletado_em === null;
            const precisaAtencao = Boolean(
                ativo &&
                mesa.status === 'Ocupada' &&
                comanda &&
                minutosSemPedido !== null &&
                minutosSemPedido >= 30
            );

            let situacaoVisual = mesa.status;
            if (!ativo) situacaoVisual = 'Inativa';
            else if (precisaAtencao) situacaoVisual = 'Atencao';

            return {
                ...mesa,
                ativo,
                situacao_visual: situacaoVisual,
                precisa_atencao: precisaAtencao,
                ultimo_pedido_em: ultimoPedidoEm,
                referencia_atividade_em: referenciaAtividade,
                minutos_sem_pedido: minutosSemPedido,
                comanda: comanda
                    ? {
                        ...comanda,
                        total_itens: Number(estatistica?.total_itens || 0)
                    }
                    : null
            };
        });
    }

    // Aplica os filtros usados pelos cards de resumo.
    filtrarPorSituacao(mesas, situacao) {
        switch (situacao) {
            case 'livres':
                return mesas.filter((mesa) => mesa.ativo && mesa.status === 'Livre');
            case 'ocupadas':
                return mesas.filter((mesa) => mesa.ativo && mesa.status !== 'Livre');
            case 'atencao':
                return mesas.filter((mesa) => mesa.precisa_atencao);
            case 'inativas':
                return mesas.filter((mesa) => !mesa.ativo);
            case 'ativas':
                return mesas.filter((mesa) => mesa.ativo);
            case 'todas':
            case 'all':
                return mesas;
            default:
                return mesas.filter((mesa) => mesa.ativo);
        }
    }

    // Calcula os totais apresentados no topo do mapa de mesas.
    montarResumo(mesas) {
        return mesas.reduce((resumo, mesa) => {
            resumo.total += 1;

            if (!mesa.ativo) {
                resumo.inativas += 1;
                return resumo;
            }

            if (mesa.status === 'Livre') resumo.livres += 1;
            else resumo.ocupadas += 1;

            if (mesa.precisa_atencao) resumo.atencao += 1;
            return resumo;
        }, {
            total: 0,
            livres: 0,
            ocupadas: 0,
            atencao: 0,
            inativas: 0
        });
    }

    // Lista, enriquece, filtra e pagina as mesas.
    async listarTodos({ status, situacao = 'ativas', termo = '', pagina = 1, limite = 24 }) {
        const paginaAtual = Math.max(Number(pagina) || 1, 1);
        const limiteAtual = Math.min(Math.max(Number(limite) || 24, 1), 120);

        const query = connection('mesas as m')
            .select(
                'm.id',
                'm.numero',
                'm.status',
                'm.qr_token',
                'm.criado_em',
                'm.atualizado_em',
                'm.deletado_em'
            );

        if (status) query.where('m.status', status);

        if (termo) {
            query.whereRaw('CAST(m.numero AS TEXT) ILIKE ?', [`%${termo}%`]);
        }

        const mesasBase = await query.orderBy('m.numero', 'asc');
        const mesasDetalhadas = await this.enriquecerMesas(mesasBase);
        const resumo = this.montarResumo(mesasDetalhadas);
        const mesasFiltradas = this.filtrarPorSituacao(mesasDetalhadas, situacao);

        const totalRegistros = mesasFiltradas.length;
        const totalPaginas = Math.max(Math.ceil(totalRegistros / limiteAtual), 1);
        const paginaSegura = Math.min(paginaAtual, totalPaginas);
        const offset = (paginaSegura - 1) * limiteAtual;

        return {
            mesas: mesasFiltradas.slice(offset, offset + limiteAtual),
            resumo,
            paginacao: {
                total_registros: totalRegistros,
                pagina_atual: paginaSegura,
                limite_por_pagina: limiteAtual,
                total_paginas: totalPaginas
            }
        };
    }

    // Busca uma mesa com o mesmo contrato utilizado na listagem.
    async listarPorId(id) {
        const mesa = await connection('mesas as m')
            .select(
                'm.id',
                'm.numero',
                'm.status',
                'm.qr_token',
                'm.criado_em',
                'm.atualizado_em',
                'm.deletado_em'
            )
            .where('m.id', id)
            .first();

        if (!mesa) lancarErro('Mesa não encontrada.', 404);

        const [mesaDetalhada] = await this.enriquecerMesas([mesa]);
        return mesaDetalhada;
    }

    // Altera o número e impede duplicidade entre mesas ativas ou inativas.
    async editar(id, { numero }, contextoReq) {
        const trx = await connection.transaction();

        try {
            const mesaExistente = await trx('mesas').where('id', id).first();

            if (!mesaExistente) lancarErro('Mesa não encontrada.', 404);

            if (numero !== mesaExistente.numero) {
                const mesaEmUso = await trx('mesas')
                    .where('numero', numero)
                    .whereNot('id', id)
                    .first();

                if (mesaEmUso) {
                    lancarErro(`Já existe outra mesa cadastrada com o número ${numero}.`, 400);
                }
            }

            await trx('mesas')
                .where('id', id)
                .update({ numero });

            await trx('logs').insert({
                tipo: 'ACAO',
                usuario_id: contextoReq.usuarioId,
                metodo: contextoReq.reqMethod,
                endpoint: contextoReq.reqUrl,
                acao: 'MESAS.EDITAR',
                descricao: `Mesa editada: ${id} - Novo número: ${numero}`,
                payload: JSON.stringify({
                    atualizacoes: { numero },
                    contexto: {
                        ip: contextoReq.ip,
                        user_agent: contextoReq.userAgent
                    }
                })
            });

            await trx.commit();
        } catch (error) {
            await trx.rollback();
            throw error;
        }

        return this.listarPorId(id);
    }

    // Altera o nome do cliente sem modificar o marco do cronômetro.
    async atualizarCliente(id, clienteNome, contextoReq) {
        const trx = await connection.transaction();

        try {
            const mesa = await trx('mesas').where({ id }).first();

            if (!mesa) lancarErro('Mesa não encontrada.', 404);
            if (mesa.deletado_em !== null) lancarErro('Não é possível editar uma mesa inativa.', 400);

            const comanda = await this.buscarComandaAtiva(id, trx);

            if (!comanda) {
                lancarErro('Esta mesa não possui uma comanda aberta para alterar o cliente.', 400);
            }

            await trx('comandas')
                .where({ id: comanda.id })
                .update({ cliente_nome: clienteNome });

            await trx('logs').insert({
                tipo: 'ACAO',
                usuario_id: contextoReq.usuarioId,
                metodo: contextoReq.reqMethod,
                endpoint: contextoReq.reqUrl,
                acao: 'MESAS.EDITAR_CLIENTE',
                descricao: `Cliente da Mesa ${mesa.numero} atualizado`,
                payload: JSON.stringify({
                    comanda_id: comanda.id,
                    cliente_nome: clienteNome,
                    contexto: {
                        ip: contextoReq.ip,
                        user_agent: contextoReq.userAgent
                    }
                })
            });

            await trx.commit();
        } catch (error) {
            await trx.rollback();
            throw error;
        }

        return this.listarPorId(id);
    }

    // Registra uma nova interação sem alterar a data real dos pedidos.
    async zerarCronometro(id, contextoReq) {
        const trx = await connection.transaction();

        try {
            const mesa = await trx('mesas').where({ id }).first();

            if (!mesa) lancarErro('Mesa não encontrada.', 404);
            if (mesa.deletado_em !== null) lancarErro('Não é possível reiniciar o cronômetro de uma mesa inativa.', 400);

            const comanda = await this.buscarComandaAtiva(id, trx);

            if (!comanda) {
                lancarErro('Esta mesa não possui uma comanda aberta.', 400);
            }

            await trx('comandas')
                .where({ id: comanda.id })
                .update({ ultima_interacao_em: trx.fn.now() });

            await trx('logs').insert({
                tipo: 'ACAO',
                usuario_id: contextoReq.usuarioId,
                metodo: contextoReq.reqMethod,
                endpoint: contextoReq.reqUrl,
                acao: 'MESAS.ZERAR_CRONOMETRO',
                descricao: `Cronômetro da Mesa ${mesa.numero} reiniciado`,
                payload: JSON.stringify({
                    comanda_id: comanda.id,
                    contexto: {
                        ip: contextoReq.ip,
                        user_agent: contextoReq.userAgent
                    }
                })
            });

            await trx.commit();
        } catch (error) {
            await trx.rollback();
            throw error;
        }

        return this.listarPorId(id);
    }

    /**
     * Altera o status operacional e também permite ativar/inativar pelo select.
     * As validações impedem status incompatíveis com uma comanda aberta.
     */
    async alterarStatus(id, novoStatus, contextoReq) {
        const trx = await connection.transaction();

        try {
            const mesa = await trx('mesas').where({ id }).first();

            if (!mesa) lancarErro('Mesa não encontrada.', 404);

            const comanda = await this.buscarComandaAtiva(id, trx);
            const mesaAtiva = mesa.deletado_em === null;

            if (novoStatus === 'Inativa') {
                if (!mesaAtiva) lancarErro('Mesa já está inativa.', 400);
                if (comanda || mesa.status !== 'Livre') {
                    lancarErro('Finalize ou cancele a comanda e deixe a mesa livre antes de inativá-la.', 400);
                }

                await trx('mesas')
                    .where({ id })
                    .update({ deletado_em: trx.fn.now() });
            } else {
                if (novoStatus === 'Livre' && comanda) {
                    lancarErro('Não é possível deixar a mesa livre enquanto houver uma comanda aberta.', 400);
                }

                if (['Ocupada', 'Fechando'].includes(novoStatus) && !comanda) {
                    lancarErro(`A mesa precisa possuir uma comanda aberta para ficar ${novoStatus}.`, 400);
                }

                if (mesaAtiva && mesa.status === novoStatus) {
                    lancarErro(`A mesa já está com o status ${novoStatus}.`, 400);
                }

                await trx('mesas')
                    .where({ id })
                    .update({
                        status: novoStatus,
                        deletado_em: null
                    });
            }

            await trx('logs').insert({
                tipo: 'ACAO',
                usuario_id: contextoReq.usuarioId,
                metodo: contextoReq.reqMethod,
                endpoint: contextoReq.reqUrl,
                acao: 'MESAS.ALTERAR_STATUS',
                descricao: `Status da Mesa ${mesa.numero} alterado para ${novoStatus}`,
                payload: JSON.stringify({
                    status_anterior: mesaAtiva ? mesa.status : 'Inativa',
                    novo_status: novoStatus,
                    contexto: {
                        ip: contextoReq.ip,
                        user_agent: contextoReq.userAgent
                    }
                })
            });

            await trx.commit();
        } catch (error) {
            await trx.rollback();
            throw error;
        }

        return this.listarPorId(id);
    }

    // Mantém compatibilidade com a ação rápida existente na listagem.
    async inativar(id, contextoReq) {
        await this.alterarStatus(id, 'Inativa', contextoReq);
    }

    // Reativação rápida sempre devolve uma mesa sem comanda ao status Livre.
    async reativar(id, contextoReq) {
        const mesa = await connection('mesas').where({ id }).first();

        if (!mesa) lancarErro('Mesa não encontrada.', 404);
        if (mesa.deletado_em === null) lancarErro('Mesa já está ativa.', 400);

        await this.alterarStatus(id, 'Livre', contextoReq);
    }
}

export default new MesasService();
