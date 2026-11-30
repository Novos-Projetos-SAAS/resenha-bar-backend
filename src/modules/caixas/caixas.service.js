import connection from '../../database/connection.js';
import lancarErro from '../../utils/error.utils.js';

class CaixasService {
    async listarCaixaAberto() {
        return connection('caixas').where('status', 'Aberto').first();
    }

    async abrir({ saldo_inicial = 0 }, contextoReq) {
        const saldoInicial = Number(saldo_inicial);
        if (!Number.isFinite(saldoInicial) || saldoInicial < 0) lancarErro('O saldo inicial deve ser um valor válido e não pode ser negativo.', 400);
        const caixaAberto = await this.listarCaixaAberto();
        if (caixaAberto) lancarErro(`Já existe um caixa aberto (ID: ${caixaAberto.id}). Encerre-o antes de abrir um novo.`, 400);

        const trx = await connection.transaction();
        try {
            const [novoCaixa] = await trx('caixas').insert({ saldo_inicial: saldoInicial, status: 'Aberto', usuario_abertura_id: contextoReq?.usuarioId || null }).returning('*');
            await trx('logs').insert({ tipo: 'ACAO', usuario_id: contextoReq?.usuarioId || null, metodo: contextoReq?.reqMethod || 'API', endpoint: contextoReq?.reqUrl, acao: 'CAIXAS.ABRIR', descricao: `Caixa ${novoCaixa.id} aberto com saldo inicial de R$ ${saldoInicial.toFixed(2)}.`, payload: JSON.stringify({ contexto: { ip: contextoReq?.ip } }) });
            await trx.commit();
            return novoCaixa;
        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }

    async fechar(contextoReq) {
        const trx = await connection.transaction();
        try {
            const caixaAberto = await trx('caixas').where('status', 'Aberto').forUpdate().first();
            if (!caixaAberto) lancarErro('Não há nenhum caixa aberto no momento para ser fechado.', 400);

            const comandasPendentes = await trx('comandas').where('caixa_id', caixaAberto.id).whereIn('status', ['Aberta', 'Aguardando Pagamento']).whereNull('deletado_em');
            if (comandasPendentes.length > 0) lancarErro(`Existem ${comandasPendentes.length} comanda(s) pendente(s). É necessário receber ou cancelar todas antes de encerrar o caixa.`, 400);

            const resumo = await trx('caixas_movimentacoes').where({ caixa_id: caixaAberto.id }).select('tipo', 'categoria', 'forma_pagamento').sum('valor as total').groupBy('tipo', 'categoria', 'forma_pagamento');
            let vendasBrutas = 0;
            let totalEstornos = 0;
            let vendasDinheiroBrutas = 0;
            let estornosDinheiro = 0;
            let totalSuprimentos = 0;
            let totalSangrias = 0;

            resumo.forEach(item => {
                const valor = Number(item.total || 0);
                const formaPagamento = String(item.forma_pagamento || '').trim().toLowerCase();
                if (item.categoria === 'VENDA') {
                    vendasBrutas += valor;
                    if (formaPagamento === 'dinheiro') vendasDinheiroBrutas += valor;
                }
                if (item.categoria === 'ESTORNO') {
                    totalEstornos += valor;
                    if (formaPagamento === 'dinheiro') estornosDinheiro += valor;
                }
                if (item.categoria === 'SUPRIMENTO' && item.tipo === 'ENTRADA') totalSuprimentos += valor;
                if (item.categoria === 'SANGRIA' && item.tipo === 'SAIDA') totalSangrias += valor;
            });

            const totalFaturado = vendasBrutas - totalEstornos;
            const vendasDinheiro = vendasDinheiroBrutas - estornosDinheiro;
            const saldoFinalGaveta = Number(caixaAberto.saldo_inicial) + vendasDinheiro + totalSuprimentos - totalSangrias;

            const [caixaFechado] = await trx('caixas').where({ id: caixaAberto.id }).update({ status: 'Fechado', total_faturado: Number(totalFaturado.toFixed(2)), fechado_em: trx.fn.now(), usuario_fechamento_id: contextoReq?.usuarioId || null }).returning('*');
            await trx('logs').insert({
                tipo: 'ACAO',
                usuario_id: contextoReq?.usuarioId || null,
                metodo: contextoReq?.reqMethod || 'API',
                endpoint: contextoReq?.reqUrl,
                acao: 'CAIXAS.FECHAR',
                descricao: `Caixa ${caixaFechado.id} encerrado. Faturamento líquido: R$ ${totalFaturado.toFixed(2)} | Dinheiro esperado: R$ ${saldoFinalGaveta.toFixed(2)}.`,
                payload: JSON.stringify({ dados: { saldo_inicial: Number(caixaAberto.saldo_inicial), vendas_brutas: vendasBrutas, total_estornos: totalEstornos, total_faturado: totalFaturado, vendas_dinheiro: vendasDinheiro, estornos_dinheiro: estornosDinheiro, suprimentos: totalSuprimentos, sangrias: totalSangrias, saldo_final_gaveta: saldoFinalGaveta }, contexto: { ip: contextoReq?.ip } })
            });
            await trx.commit();
            return {
                ...caixaFechado,
                vendas_brutas: Number(vendasBrutas.toFixed(2)),
                total_estornos: Number(totalEstornos.toFixed(2)),
                total_faturado: Number(totalFaturado.toFixed(2)),
                vendas_dinheiro: Number(vendasDinheiro.toFixed(2)),
                estornos_dinheiro: Number(estornosDinheiro.toFixed(2)),
                total_suprimentos: Number(totalSuprimentos.toFixed(2)),
                total_sangrias: Number(totalSangrias.toFixed(2)),
                saldo_final_gaveta: Number(saldoFinalGaveta.toFixed(2))
            };
        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }

    async registrarMovimento({ categoria, valor, observacao }, contextoReq) {
        const valorMovimento = Number(valor);
        if (!['SANGRIA', 'SUPRIMENTO'].includes(categoria)) lancarErro('Categoria de movimentação inválida.', 400);
        if (!Number.isFinite(valorMovimento) || valorMovimento <= 0) lancarErro('O valor da movimentação deve ser maior que zero.', 400);
        const caixaAberto = await this.listarCaixaAberto();
        if (!caixaAberto) lancarErro('Não há nenhum caixa aberto para registrar esta movimentação.', 400);
        const tipo = categoria === 'SANGRIA' ? 'SAIDA' : 'ENTRADA';

        const trx = await connection.transaction();
        try {
            const [novaMovimentacao] = await trx('caixas_movimentacoes').insert({ caixa_id: caixaAberto.id, tipo, categoria, valor: valorMovimento, forma_pagamento: 'Dinheiro', observacao: observacao?.trim() || null, usuario_id: contextoReq?.usuarioId || null }).returning('*');
            await trx('logs').insert({ tipo: 'ACAO', usuario_id: contextoReq?.usuarioId || null, metodo: contextoReq?.reqMethod || 'API', endpoint: contextoReq?.reqUrl, acao: `CAIXAS.${categoria}`, descricao: `${categoria} registrada no valor de R$ ${valorMovimento.toFixed(2)}. Obs: ${observacao || 'Sem observação'}.`, payload: JSON.stringify({ contexto: { ip: contextoReq?.ip } }) });
            await trx.commit();
            return novaMovimentacao;
        } catch (error) {
            await trx.rollback();
            throw error;
        }
    }

    async listarMovimentacoesAtuais() {
        const caixaAberto = await this.listarCaixaAberto();
        if (!caixaAberto) return [];
        return connection('caixas_movimentacoes as cm')
            .where('cm.caixa_id', caixaAberto.id)
            .select('cm.*')
            .select(connection.raw(`CASE WHEN cm.venda_id IS NOT NULL THEN 'Venda rápida' WHEN cm.comanda_id IS NOT NULL THEN 'Comanda' ELSE 'Caixa' END AS origem`))
            .select(connection.raw(`CASE WHEN cm.venda_id IS NOT NULL THEN 'Venda #' || cm.venda_id WHEN cm.comanda_id IS NOT NULL THEN 'Comanda #' || cm.comanda_id ELSE cm.categoria::text END AS referencia`))
            .orderBy('cm.criado_em', 'desc');
    }
}

export default new CaixasService();
