/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> } 
 */
export async function seed(knex) {
    // Deleta TODAS as entradas existentes na tabela de cargos
    await knex('cargos').del();
    await knex('metodos_pagamento').del();

    // Insere os cargos padrão do sistema
    await knex('cargos').insert([
        {
            id: 1, // Fixamos o ID para facilitar a vinculação do primeiro usuário
            nome: 'Admin',
            descricao: 'Acesso total ao sistema, relatórios e configurações.',
            ativo: true
        },
        {
            id: 2,
            nome: 'Garçom',
            descricao: 'Acesso restrito ao lançamento de pedidos, comandas e mesas.',
            ativo: true
        }
    ]);

    await knex('metodos_pagamento')
        .insert([
            { nome: 'Pix' },
            { nome: 'Dinheiro' },
            { nome: 'Cartão de Crédito' },
            { nome: 'Cartão de Débito' }
        ])
}