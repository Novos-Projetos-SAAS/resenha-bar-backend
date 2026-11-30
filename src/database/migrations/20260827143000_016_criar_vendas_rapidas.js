/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function up(knex) {
    await knex.schema.createTable('vendas', table => {
        table.increments('id').primary();
        table.integer('caixa_id').unsigned().notNullable().references('id').inTable('caixas').onDelete('RESTRICT').onUpdate('CASCADE');
        table.integer('usuario_id').unsigned().nullable().references('id').inTable('usuarios').onDelete('SET NULL').onUpdate('CASCADE');
        table.enu('status', ['Finalizada', 'Cancelada'], { useNative: true, enumName: 'status_venda_enum' }).notNullable().defaultTo('Finalizada');
        table.decimal('valor_total', 10, 2).notNullable();
        table.string('metodo_pagamento', 50).notNullable();
        table.decimal('valor_recebido', 10, 2).nullable();
        table.decimal('troco', 10, 2).notNullable().defaultTo(0);
        table.string('observacao', 255).nullable();
        table.string('motivo_cancelamento', 255).nullable();
        table.timestamp('finalizado_em').notNullable().defaultTo(knex.fn.now());
        table.timestamp('cancelado_em').nullable();
        table.timestamp('criado_em').notNullable().defaultTo(knex.fn.now());
        table.timestamp('atualizado_em').notNullable().defaultTo(knex.fn.now());
        table.timestamp('deletado_em').nullable();
        table.index('caixa_id');
        table.index('usuario_id');
        table.index('status');
        table.index('criado_em');
    });

    await knex.schema.createTable('vendas_itens', table => {
        table.increments('id').primary();
        table.integer('venda_id').unsigned().notNullable().references('id').inTable('vendas').onDelete('CASCADE').onUpdate('CASCADE');
        table.integer('produto_id').unsigned().nullable().references('id').inTable('produtos').onDelete('SET NULL').onUpdate('CASCADE');
        table.string('produto_nome', 100).notNullable();
        table.integer('quantidade').unsigned().notNullable();
        table.decimal('preco_unitario', 10, 2).notNullable();
        table.decimal('subtotal', 10, 2).notNullable();
        table.string('observacao', 255).nullable();
        table.timestamp('criado_em').notNullable().defaultTo(knex.fn.now());
        table.index('venda_id');
        table.index('produto_id');
    });

    await knex.schema.alterTable('caixas_movimentacoes', table => {
        table.integer('venda_id').unsigned().nullable().references('id').inTable('vendas').onDelete('SET NULL').onUpdate('CASCADE');
        table.index('venda_id');
    });

    await knex.raw(`ALTER TYPE categoria_mov_enum ADD VALUE IF NOT EXISTS 'ESTORNO';`);
    await knex.raw(`
        CREATE TRIGGER tg_atualizar_data_de_modificacao_vendas
        BEFORE UPDATE ON vendas
        FOR EACH ROW
        EXECUTE PROCEDURE atualizar_data_de_modificacao();
    `);
}

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function down(knex) {
    const [{ total }] = await knex('caixas_movimentacoes').where('categoria', 'ESTORNO').count('* as total');
    if (Number(total) > 0) throw new Error('Rollback bloqueado: existem movimentações ESTORNO. Preserve os dados ou remova os estornos conscientemente antes de reverter esta migration.');

    await knex.raw('DROP TRIGGER IF EXISTS tg_atualizar_data_de_modificacao_vendas ON vendas;');

    await knex.schema.alterTable('caixas_movimentacoes', table => {
        table.dropIndex('venda_id');
        table.dropColumn('venda_id');
    });

    await knex.schema.dropTableIfExists('vendas_itens');
    await knex.schema.dropTableIfExists('vendas');
    await knex.raw('DROP TYPE IF EXISTS status_venda_enum;');

    await knex.raw(`ALTER TABLE caixas_movimentacoes ALTER COLUMN categoria TYPE text USING categoria::text;`);
    await knex.raw('DROP TYPE IF EXISTS categoria_mov_enum;');
    await knex.raw(`CREATE TYPE categoria_mov_enum AS ENUM ('VENDA', 'SANGRIA', 'SUPRIMENTO');`);
    await knex.raw(`ALTER TABLE caixas_movimentacoes ALTER COLUMN categoria TYPE categoria_mov_enum USING categoria::categoria_mov_enum;`);
}
