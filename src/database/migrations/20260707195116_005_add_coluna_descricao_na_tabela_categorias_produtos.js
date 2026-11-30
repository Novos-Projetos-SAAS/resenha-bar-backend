/**
 * @param { import("knex").Knex } knex
 * @returns { Promise }
 */
export function up(knex) {
    return knex.schema.alterTable('categorias_produtos', (table) => {
        // Adiciona a nova coluna, permitindo que seja nula para não quebrar os registros que já existem
        table.string('descricao'); 
    });
}

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise }
 */
export function down(knex) {
    return knex.schema.alterTable('categorias_produtos', (table) => {
        // Remove a coluna caso você precise reverter (rollback) o banco de dados
        table.dropColumn('descricao');
    });
}