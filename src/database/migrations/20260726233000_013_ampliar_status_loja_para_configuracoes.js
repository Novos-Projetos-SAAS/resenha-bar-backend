/**
 * Amplia o registro único de status da loja com os dados necessários
 * para auditoria e exibição na página administrativa de configurações.
 *
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function up(knex) {
    await knex.schema.alterTable('status_loja', (table) => {
        table.timestamp('aberto_em').nullable();
        table.timestamp('fechado_em').nullable();
        table.string('motivo_fechamento', 255).nullable();
        table.timestamp('criado_em').notNullable().defaultTo(knex.fn.now());

        table.integer('alterado_por').unsigned().nullable();
        table.foreign('alterado_por')
            .references('id')
            .inTable('usuarios')
            .onDelete('SET NULL')
            .onUpdate('CASCADE');
    });

    // Preserva o estado existente e preenche a data inicial de forma coerente.
    await knex.raw(`
        UPDATE status_loja
        SET aberto_em = CASE
                WHEN esta_aberta = TRUE THEN COALESCE(atualizado_em, NOW())
                ELSE aberto_em
            END,
            fechado_em = CASE
                WHEN esta_aberta = FALSE THEN COALESCE(atualizado_em, NOW())
                ELSE fechado_em
            END
    `);
}

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function down(knex) {
    await knex.schema.alterTable('status_loja', (table) => {
        table.dropForeign('alterado_por');
        table.dropColumn('alterado_por');
        table.dropColumn('motivo_fechamento');
        table.dropColumn('fechado_em');
        table.dropColumn('aberto_em');
        table.dropColumn('criado_em');
    });
}
