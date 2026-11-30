/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function up(knex) {
    await knex.schema.alterTable('usuarios', (table) => {
        table.string('token_reset').nullable();
        table.timestamp('expiracao_token').nullable();
    });
}

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function down(knex) {
    await knex.schema.alterTable('usuarios', (table) => {
        table.dropColumn('token_reset');
        table.dropColumn('expiracao_token');
    });
}
