/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function up(knex) {
    return knex.schema
        // Tabela de Níveis de Acesso
        .createTable('cargos', (table) => {
            table.increments('id').primary();
            table.string('nome').notNullable().unique();
            table.string('descricao').notNullable();
            table.boolean('ativo').defaultTo(true);
            table.timestamp('criado_em').defaultTo(knex.fn.now());
            table.timestamp('atualizado_em').defaultTo(knex.fn.now());
            table.timestamp('deletado_em').nullable();
        })

        // Tabela de Usuários
        .createTable('usuarios', (table) => {
            table.increments('id').primary();
            table.string('nome').notNullable();
            table.string('email', 100).unique().notNullable();
            table.string('senha_hash', 255).notNullable();

            // chave estrangeira para o nível de acesso
            table.integer('cargo_id')
                .unsigned()
                .notNullable();
            table.foreign('cargo_id')
                .references('id')
                .inTable('cargos')
                .onDelete('RESTRICT')
                .onUpdate('CASCADE');
            table.timestamp('criado_em').defaultTo(knex.fn.now());
            table.timestamp('atualizado_em').defaultTo(knex.fn.now());
            table.timestamp('deletado_em').nullable();
            table.boolean('ativo').defaultTo(true);
        })

        // Tabela de logs
        .createTable('logs', (table) => {
            table.increments('id').primary();
            table.integer('usuario_id').unsigned().nullable();
            table.foreign('usuario_id')
                .references('id')
                .inTable('usuarios')
                .onDelete('SET NULL') // Se o usuário for deletado, o log permanece, mas o usuário_id é setado para NULL
                .onUpdate('CASCADE');
            table.string('acao', 50).notNullable();
            table.text('descricao').notNullable();
            table.timestamp('criado_em').defaultTo(knex.fn.now());
        })

        // Tabela de status da loja
        .createTable('status_loja', (table) => {
            table.increments('id').primary();
            table.boolean('esta_aberta').defaultTo(true);
            table.timestamp('atualizado_em').defaultTo(knex.fn.now());
        })

        // Tabela de métodos de pagamento
        .createTable('metodos_pagamento', (table) => {
            table.increments('id').primary();
            table.string('nome', 50).notNullable().unique();
            table.boolean('ativo').defaultTo(true);
        })

        // Tabela de Categorias de Produtos
        .createTable('categorias_produtos', (table) => {
            table.increments('id').primary();
            table.string('nome', 50).notNullable().unique();
            table.boolean('ativo').defaultTo(true);
            table.timestamp('criado_em').defaultTo(knex.fn.now());
            table.timestamp('atualizado_em').defaultTo(knex.fn.now());
            table.timestamp('deletado_em').nullable();
        })

        // Tabela de Produtos
        .createTable('produtos', (table) => {
            table.increments('id').primary();
            table.string('nome', 100).notNullable();
            table.text('descricao').nullable();
            table.decimal('preco', 10, 2).notNullable();
            table.boolean('ativo').defaultTo(true);

            table.integer('categoria_produtos_id').unsigned().notNullable();
            table.foreign('categoria_produtos_id')
                .references('id')
                .inTable('categorias_produtos')
                .onDelete('RESTRICT')
                .onUpdate('CASCADE');

            table.timestamp('criado_em').defaultTo(knex.fn.now());
            table.timestamp('atualizado_em').defaultTo(knex.fn.now());
            table.timestamp('deletado_em').nullable();
        })

        // Tabela de Mesas
        .createTable('mesas', (table) => {
            table.increments('id').primary();
            table.integer('numero').notNullable().unique();
            table.enu('status', ['Livre', 'Ocupada', 'Fechando'], { useNative: true, enumName: 'status_mesa' }).defaultTo('Livre');
            table.string('qr_token', 255).nullable();

            table.timestamp('criado_em').defaultTo(knex.fn.now());
            table.timestamp('atualizado_em').defaultTo(knex.fn.now());
            table.timestamp('deletado_em').nullable();
        })

        // Tabela de Comandas
        .createTable('comandas', (table) => {
            table.increments('id').primary();

            table.integer('mesa_id').unsigned().notNullable();
            table.foreign('mesa_id')
                .references('id')
                .inTable('mesas')
                .onDelete('RESTRICT') // Não deixa deletar a mesa se tiver comanda
                .onUpdate('CASCADE');

            table.string('cliente_nome', 100).nullable();
            table.enu('status', ['Aberta', 'Aguardando Pagamento', 'Paga', 'Cancelada'], { useNative: true, enumName: 'status_comanda' }).defaultTo('Aberta');
            table.decimal('valor_total', 10, 2).notNullable().defaultTo(0);
            table.string('metodo_pagamento', 50).nullable();

            table.timestamp('fechado_em').nullable();
            table.timestamp('criado_em').defaultTo(knex.fn.now());
            table.timestamp('atualizado_em').defaultTo(knex.fn.now());
            table.timestamp('deletado_em').nullable();
        })

        // Tabela de Itens da Comanda
        .createTable('itens_comanda', (table) => {
            table.increments('id').primary();

            table.integer('comanda_id').unsigned().notNullable();
            table.foreign('comanda_id')
                .references('id')
                .inTable('comandas')
                .onDelete('CASCADE') // Se a comanda for excluída (hard delete), apaga os itens
                .onUpdate('CASCADE');

            table.integer('produto_id').unsigned().notNullable();
            table.foreign('produto_id')
                .references('id')
                .inTable('produtos')
                .onDelete('RESTRICT')
                .onUpdate('CASCADE');

            table.integer('quantidade').unsigned().notNullable().defaultTo(1);
            table.decimal('preco_unitario', 10, 2).notNullable();
            table.string('observacao', 255).nullable();

            table.enu('status_pedido', ['Pendente', 'Preparando', 'Entregue'], { useNative: true, enumName: 'status_item_comanda' }).defaultTo('Pendente');
            table.enu('origem', ['Garçom', 'Cliente'], { useNative: true, enumName: 'origem_pedido' }).defaultTo('Garçom');

            table.timestamp('criado_em').defaultTo(knex.fn.now());
            table.timestamp('atualizado_em').defaultTo(knex.fn.now());
            table.timestamp('deletado_em').nullable();
        })
};

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function down(knex) {
    await knex.schema
        .dropTableIfExists('itens_comanda')
        .dropTableIfExists('comandas')
        .dropTableIfExists('mesas')
        .dropTableIfExists('produtos')
        .dropTableIfExists('categorias_produtos')
        .dropTableIfExists('metodos_pagamento')
        .dropTableIfExists('status_loja')
        .dropTableIfExists('logs')
        .dropTableIfExists('usuarios')
        .dropTableIfExists('cargos');
    
    // Drop dos tipos ENUM criados
    await knex.raw('DROP TYPE IF EXISTS status_mesa');
    await knex.raw('DROP TYPE IF EXISTS status_comanda');
    await knex.raw('DROP TYPE IF EXISTS status_item_comanda');
    await knex.raw('DROP TYPE IF EXISTS origem_pedido');
};
