import caixasService from './caixas.service.js';
import vendasService from '../vendas/vendas.service.js';

class CaixasController {
    async buscarStatusAtual(req, res, next) {
        try {
            const caixaAberto = await caixasService.listarCaixaAberto();
            if (!caixaAberto) return res.status(200).json({ status: 'success', message: 'Nenhum caixa aberto no momento.', data: { caixa_aberto: false, caixa: null } });
            return res.status(200).json({ status: 'success', data: { caixa_aberto: true, caixa: caixaAberto } });
        } catch (error) {
            next(error);
        }
    }

    async abrir(req, res, next) {
        try {
            const contexto = req.contexto || {};
            contexto.usuarioId = req.usuario?.id;
            const novoCaixa = await caixasService.abrir({ saldo_inicial: req.body.saldo_inicial ? parseFloat(req.body.saldo_inicial) : 0 }, contexto);
            return res.status(201).json({ status: 'success', message: 'Caixa aberto com sucesso e pronto para operações.', data: { novoCaixa } });
        } catch (error) {
            next(error);
        }
    }

    async fechar(req, res, next) {
        try {
            const contexto = req.contexto || {};
            contexto.usuarioId = req.usuario?.id;
            const caixaFechado = await caixasService.fechar(contexto);
            return res.status(200).json({ status: 'success', message: 'Caixa encerrado com sucesso. Relatório financeiro gerado.', data: { caixaFechado } });
        } catch (error) {
            next(error);
        }
    }

    async registrarMovimentoManual(req, res, next) {
        try {
            const { tipo, categoria, valor, forma_pagamento, observacao } = req.body;
            if (!['ENTRADA', 'SAIDA'].includes(tipo) || !['SANGRIA', 'SUPRIMENTO'].includes(categoria)) return res.status(400).json({ status: 'error', message: 'Tipo ou categoria de movimentação inválida.' });
            const contexto = req.contexto || {};
            contexto.usuarioId = req.usuario?.id;
            const movimentacao = await caixasService.registrarMovimento({ tipo, categoria, valor: parseFloat(valor), forma_pagamento: forma_pagamento || 'DINHEIRO', observacao }, contexto);
            return res.status(201).json({ status: 'success', message: `${categoria === 'SANGRIA' ? 'Sangria' : 'Suprimento'} registrado com sucesso.`, data: { movimentacao } });
        } catch (error) {
            next(error);
        }
    }

    async listarMovimentacoes(req, res, next) {
        try {
            const movimentacoes = await caixasService.listarMovimentacoesAtuais();
            return res.status(200).json({ status: 'success', data: { movimentacoes } });
        } catch (error) {
            next(error);
        }
    }

    async vendaRapida(req, res, next) {
        try {
            const contexto = req.contexto || {};
            contexto.usuarioId = req.usuario?.id;
            const resultado = await vendasService.finalizarVendaRapida(req.body, contexto);
            return res.status(resultado.repetida ? 200 : 201).json({ status: 'success', message: 'Venda rápida concluída com sucesso.', data: resultado });
        } catch (error) {
            next(error);
        }
    }
}

export default new CaixasController();
