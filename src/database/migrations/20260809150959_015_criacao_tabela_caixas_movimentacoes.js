/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function up(knex) {
    // 1. Apaga os ENUMs se eles já existirem de uma tentativa anterior falha
    await knex.raw(`DROP TYPE IF EXISTS tipo_movimentacao_enum CASCADE;`);
    await knex.raw(`DROP TYPE IF EXISTS categoria_mov_enum CASCADE;`);

    // 2. Agora cria a tabela normalmente
    return knex.schema.createTable('caixas_movimentacoes', (table) => {
        table.increments('id').primary();
        
        table.integer('caixa_id').unsigned().notNullable()
             .references('id').inTable('caixas').onDelete('CASCADE');
             
        table.enu('tipo', ['ENTRADA', 'SAIDA'], { useNative: true, enumName: 'tipo_movimentacao_enum' }).notNullable();
        
        table.enu('categoria', ['VENDA', 'SANGRIA', 'SUPRIMENTO'], { useNative: true, enumName: 'categoria_mov_enum' }).notNullable();
        
        table.decimal('valor', 10, 2).notNullable();
        
        table.string('forma_pagamento', 50).notNullable(); 
        
        table.integer('comanda_id').unsigned().nullable()
             .references('id').inTable('comandas').onDelete('SET NULL');
             
        table.string('observacao', 255).nullable(); 
        
        table.integer('usuario_id').unsigned().references('id').inTable('usuarios');
        
        table.timestamp('criado_em').defaultTo(knex.fn.now());
    });
}

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function down(knex) {
    // 1. Apaga a tabela
    await knex.schema.dropTableIfExists('caixas_movimentacoes');
    
    // 2. Apaga os ENUMs para deixar o banco limpo no rollback
    await knex.raw(`DROP TYPE IF EXISTS tipo_movimentacao_enum CASCADE;`);
    await knex.raw(`DROP TYPE IF EXISTS categoria_mov_enum CASCADE;`);
}