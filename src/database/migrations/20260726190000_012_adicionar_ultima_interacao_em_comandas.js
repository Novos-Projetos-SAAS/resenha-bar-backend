/**
 * Adiciona um marco independente para ações manuais na mesa.
 * O campo permite zerar o cronômetro sem alterar a data real dos pedidos.
 */
export async function up(knex) {
    const colunaExiste = await knex.schema.hasColumn('comandas', 'ultima_interacao_em');

    if (!colunaExiste) {
        await knex.schema.alterTable('comandas', (table) => {
            table.timestamp('ultima_interacao_em').nullable();
        });
    }
}

/**
 * Remove somente o campo criado por esta migration.
 */
export async function down(knex) {
    const colunaExiste = await knex.schema.hasColumn('comandas', 'ultima_interacao_em');

    if (colunaExiste) {
        await knex.schema.alterTable('comandas', (table) => {
            table.dropColumn('ultima_interacao_em');
        });
    }
}
