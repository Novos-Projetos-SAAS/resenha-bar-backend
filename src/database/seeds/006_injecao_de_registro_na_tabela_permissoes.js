/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> } 
 */
import chalk from 'chalk';
import logSymbols from 'log-symbols';

export async function seed(knex) {
    // 1. Limpa as tabelas respeitando a integridade referencial
    await knex('permissoes_usuarios').del();
    await knex('permissoes').del();

    // 2. Catálogo completo de permissões com a arquitetura de Status (Soft Delete)
    const listaPermissoes = [
        // --- MÓDULO: CAIXAS ---
        { nome: 'caixas.abrir', descricao: 'Abrir o caixa e iniciar turno' },
        { nome: 'caixas.fechar', descricao: 'Fechar o caixa' },
        { nome: 'caixas.visualizar', descricao: 'Visualizar status atual do caixa' },

        // --- MÓDULO: LOJA E CONFIGURAÇÕES ---
        { nome: 'loja.status', descricao: 'Abrir e fechar a loja para receber pedidos online' },
        { nome: 'loja.configurar', descricao: 'Editar horários, taxas de entrega e regras' },

        // --- MÓDULO: MESAS ---
        { nome: 'mesas.listar', descricao: 'Visualizar todas as mesas' },
        { nome: 'mesas.criar', descricao: 'Cadastrar novas mesas' },
        { nome: 'mesas.editar', descricao: 'Editar capacidade ou número da mesa' },
        { nome: 'mesas.status', descricao: 'Ativar ou inativar mesas no sistema' },

        // --- MÓDULO: COMANDAS / PEDIDOS ---
        { nome: 'comandas.listar', descricao: 'Listar comandas ou pedidos ativos' },
        { nome: 'comandas.abrir', descricao: 'Abrir uma nova comanda para uma mesa ou cliente' },
        { nome: 'comandas.editar', descricao: 'Editar dados do cliente na comanda' },
        { nome: 'comandas.fechar', descricao: 'Fechar comanda e realizar recebimento' },
        { nome: 'comandas.cancelar', descricao: 'Cancelar comandas/pedidos inteiros' },

        // --- MÓDULO: ITENS DA COMANDA ---
        { nome: 'itens_comanda.adicionar', descricao: 'Adicionar produtos à comanda' },
        { nome: 'itens_comanda.remover', descricao: 'Excluir itens lançados incorretamente (Delete Real)' },

        // --- MÓDULO: COZINHA (KDS) ---
        { nome: 'cozinha.fila', descricao: 'Visualizar a fila de preparo da cozinha' },
        { nome: 'cozinha.status', descricao: 'Atualizar status do preparo (Pendente, Preparando, Entregue)' },

        // --- MÓDULO: CATEGORIAS DE ALIMENTOS ---
        { nome: 'categorias_alimentos.listar', descricao: 'Visualizar categorias de alimentos' },
        { nome: 'categorias_alimentos.criar', descricao: 'Cadastrar novas categorias' },
        { nome: 'categorias_alimentos.editar', descricao: 'Editar categorias existentes' },
        { nome: 'categorias_alimentos.status', descricao: 'Ativar ou inativar categorias' },

        // --- MÓDULO: ALIMENTOS / PRODUTOS ---
        { nome: 'alimentos.listar', descricao: 'Visualizar lista de alimentos cadastrados' },
        { nome: 'alimentos.criar', descricao: 'Cadastrar novos alimentos' },
        { nome: 'alimentos.editar', descricao: 'Editar preços, nomes ou receitas' },
        { nome: 'alimentos.status', descricao: 'Ativar ou inativar alimentos do cardápio' },
        { nome: 'alimentos.estoque', descricao: 'Alterar a disponibilidade diária do item' },

        // --- MÓDULO: TAMANHOS DE MARMITAS ---
        { nome: 'tamanhos_marmitas.listar', descricao: 'Visualizar tamanhos de marmitas' },
        { nome: 'tamanhos_marmitas.criar', descricao: 'Cadastrar novos tamanhos e preços' },
        { nome: 'tamanhos_marmitas.editar', descricao: 'Editar regras de tamanhos' },
        { nome: 'tamanhos_marmitas.status', descricao: 'Ativar ou inativar tamanhos de marmitas' },

        // --- MÓDULO: MÉTODOS DE PAGAMENTO ---
        { nome: 'metodos_pagamento.listar', descricao: 'Visualizar métodos de pagamento' },
        { nome: 'metodos_pagamento.criar', descricao: 'Cadastrar novos métodos de pagamento' },
        { nome: 'metodos_pagamento.editar', descricao: 'Editar métodos de pagamento existentes' },
        { nome: 'metodos_pagamento.status', descricao: 'Ativar ou inativar métodos de pagamento' },

        // --- MÓDULO: USUÁRIOS (FUNCIONÁRIOS) ---
        { nome: 'usuarios.listar', descricao: 'Visualizar lista de funcionários' },
        { nome: 'usuarios.visualizar', descricao: 'Visualizar detalhes de um funcionário específico' },
        { nome: 'usuarios.criar', descricao: 'Cadastrar novos funcionários' },
        { nome: 'usuarios.editar', descricao: 'Editar dados de funcionários' },
        { nome: 'usuarios.status', descricao: 'Ativar ou inativar (bloquear) funcionários' },

        // --- MÓDULO: PERMISSÕES / NÍVEIS DE ACESSO ---
        { nome: 'permissoes.listar', descricao: 'Visualizar todas as permissões do sistema' },
        { nome: 'permissoes.visualizar', descricao: 'Visualizar quais permissões um usuário possui' },
        { nome: 'permissoes.gerenciar', descricao: 'Atribuir ou remover permissões de usuários' },

        // --- MÓDULO: RELATÓRIOS ---
        { nome: 'relatorios.vendas', descricao: 'Visualizar estatísticas de produtos vendidos' },
        { nome: 'relatorios.financeiro', descricao: 'Visualizar faturamento e fluxo de caixa' }
    ];

    // 3. Insere a lista unificada no banco de dados
    await knex('permissoes').insert(listaPermissoes);

    // 4. Feedback visual no terminal
    console.log(`\n${logSymbols.success} ${chalk.green.bold('SEED DE PERMISSÕES CONCLUÍDO COM SUCESSO')}`);
    console.log(`${logSymbols.info} ${chalk.cyan(`${listaPermissoes.length} permissões foram catalogadas na base de dados.`)}\n`);
}