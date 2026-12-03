import lancarErro from '../../utils/error.utils.js';

export function avaliarAtendimentoPublico(lojaAberta, caixaAberto) {
    if (!lojaAberta) {
        return {
            aceitando_pedidos: false,
            motivo: 'LOJA_FECHADA',
            mensagem: 'O estabelecimento está fechado no momento.'
        };
    }

    if (!caixaAberto) {
        return {
            aceitando_pedidos: false,
            motivo: 'CAIXA_FECHADO',
            mensagem: 'O local está aberto, mas ainda não está recebendo pedidos.'
        };
    }

    return {
        aceitando_pedidos: true,
        motivo: null,
        mensagem: null
    };
}

class AtendimentoPublicoService {
    async obterStatus() {
        const { default: connection } = await import('../../database/connection.js');
        const { default: statusLojaService } = await import('../status-loja/status-loja.service.js');
        const [loja, caixa] = await Promise.all([
            statusLojaService.buscarPublico(),
            connection('caixas')
                .select('id')
                .where({ status: 'Aberto' })
                .orderBy('id', 'desc')
                .first()
        ]);

        return {
            ...avaliarAtendimentoPublico(Boolean(loja?.esta_aberta), Boolean(caixa)),
            loja_aberta: Boolean(loja?.esta_aberta),
            caixa_aberto: Boolean(caixa)
        };
    }

    garantir(status) {
        if (!status?.aceitando_pedidos) {
            lancarErro(
                status?.mensagem || 'No momento não estamos recebendo novos pedidos.',
                403
            );
        }

        return status;
    }

    async garantirDisponivel() {
        const status = await this.obterStatus();
        return this.garantir(status);
    }
}

export default new AtendimentoPublicoService();
