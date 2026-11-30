/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function up(knex) {
    return knex.schema.createTable('caixas', (table) => {
        table.increments('id').primary();
        
        // Saldo inicial que fica na gaveta para troco
        table.decimal('saldo_inicial', 10, 2).notNullable().defaultTo(0.00);
        
        // Faturamento total do turno (calculado no fechamento)
        table.decimal('total_faturado', 10, 2).notNullable().defaultTo(0.00);
        
        table.enu('status', ['Aberto', 'Fechado'], { 
            useNative: true, 
            enumName: 'status_caixa_enum' 
        }).defaultTo('Aberto');
        
        table.timestamp('aberto_em').defaultTo(knex.fn.now());
        table.timestamp('fechado_em');
        
        table.integer('usuario_abertura_id').unsigned(); // Opcional: quem abriu o caixa
        table.integer('usuario_fechamento_id').unsigned(); // Opcional: quem fechou o caixa
    });
}

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function down(knex) {
    return knex.schema.dropTable('caixas');
}