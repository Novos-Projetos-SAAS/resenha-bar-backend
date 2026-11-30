/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function up(knex) {
    return knex.schema.createTable('convites_cadastro', (table) => {
        table.increments('id').primary();
        
        // O token único que vai na URL (ex: a1b2c3d4-...)
        table.string('token').unique().notNullable();
        
        // Qual cargo esse convite vai dar para o novo funcionário?
        table.integer('cargo_id').unsigned().notNullable()
            .references('id').inTable('cargos')
            .onDelete('CASCADE');
            
        // Qual admin gerou esse link? (Para auditoria)
        table.integer('criado_por').unsigned().notNullable()
            .references('id').inTable('usuarios')
            .onDelete('CASCADE');
            
        // Controle de uso (Magic Link de Uso Único)
        table.boolean('usado').defaultTo(false);
        
        // Se já foi usado, quem foi o funcionário criado a partir dele?
        table.integer('usuario_criado_id').unsigned().nullable()
            .references('id').inTable('usuarios')
            .onDelete('SET NULL');
            
        // Data limite de validade do link (ex: 2 horas)
        table.timestamp('expira_em').notNullable();
        
        // Padrão de datas de criação e atualização
        table.timestamp('criado_em').defaultTo(knex.fn.now());
        table.timestamp('atualizado_em').defaultTo(knex.fn.now());
    });
}

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function down(knex) {
    return knex.schema.dropTable('convites_cadastro');
}