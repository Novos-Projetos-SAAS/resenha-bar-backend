/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function up(knex) {
    // Tabela catálogo com todas as permissões do sistema
    await knex.schema.createTable('permissoes', (table) => {
        table.increments('id').primary();
        table.string('nome').notNullable().unique(); // Ex: 'comandas.abrir'
        table.string('descricao').notNullable();
        table.timestamp('criado_em').defaultTo(knex.fn.now());
    });

    // Tabela pivô (N:N) - Vincula o Usuário às Permissões
    await knex.schema.createTable('permissoes_usuarios', (table) => {
        // NOTA: Se o seu usuario_id for UUID, troque .integer() por .uuid()
        table.integer('usuario_id').unsigned().notNullable()
            .references('id').inTable('usuarios').onDelete('CASCADE');
            
        table.integer('permissao_id').unsigned().notNullable()
            .references('id').inTable('permissoes').onDelete('CASCADE');
            
        // Chave primária composta para evitar permissões duplicadas para o mesmo usuário
        table.primary(['usuario_id', 'permissao_id']);
    });
}

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function down(knex) {
    await knex.schema.dropTableIfExists('permissoes_usuarios');
    await knex.schema.dropTableIfExists('permissoes');
}