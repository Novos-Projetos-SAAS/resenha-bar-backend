/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function up(knex) {
    return knex.schema.alterTable('logs', (table) => {
        // 1. Adiciona flag para distinguir entre ações de sucesso e falhas ('ACAO', 'ERRO', 'LOGIN', etc)
        // O index() cria um índice no banco, deixando a busca absurdamente mais rápida quando você for filtrar apenas os erros.
        table.string('tipo', 20).notNullable().defaultTo('ACAO').index();

        // 2. Adiciona campos para rastreabilidade da requisição HTTP
        table.string('metodo', 10).nullable();      // Armazena GET, POST, PATCH, DELETE
        table.string('endpoint', 255).nullable().index(); // Armazena a URL exata (ex: /api/comandas/5)

        // 3. Campo JSONB para detalhes flexíveis
        // No caso de sucesso: guarda os dados que foram alterados (valores antigos/novos).
        // No caso de erro: guarda a mensagem do erro (stack trace) ou o corpo (body) da requisição que falhou.
        table.jsonb('payload').nullable();
    });
};

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function down(knex) {
    // Caso precise reverter a migration, apagamos apenas as colunas que acabamos de criar
    return knex.schema.alterTable('logs', (table) => {
        table.dropColumn('payload');
        table.dropColumn('endpoint');
        table.dropColumn('metodo');
        table.dropColumn('tipo');
    });
};