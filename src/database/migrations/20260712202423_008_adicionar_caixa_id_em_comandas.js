/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function up(knex) {
    return knex.schema.alterTable('comandas', (table) => {
        table.integer('caixa_id')
            .unsigned()
            .references('id')
            .inTable('caixas')
            .onDelete('RESTRICT') // Impede deletar um caixa se ele tiver comandas
            .onUpdate('CASCADE');
    });
}

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function down(knex) {
    return knex.schema.alterTable('comandas', (table) => {
        table.dropColumn('caixa_id');
    });
}