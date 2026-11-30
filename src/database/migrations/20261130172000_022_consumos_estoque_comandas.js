export async function up(knex) {
    await knex.schema.createTable('estoque_consumos_comanda', t=>{
        t.increments('id').primary();
        t.integer('item_comanda_id').notNullable().references('id').inTable('itens_comanda').onDelete('RESTRICT');
        t.integer('item_estoque_id').notNullable().references('id').inTable('itens_estoque').onDelete('RESTRICT');
        t.integer('operacao_id').notNullable().references('id').inTable('estoque_operacoes').onDelete('RESTRICT');
        t.decimal('quantidade',15,3).notNullable();
        t.timestamp('criado_em',{useTz:true}).notNullable().defaultTo(knex.fn.now());
        t.unique(['item_comanda_id','item_estoque_id']);
        t.index(['operacao_id']);
    });
    await knex.raw('ALTER TABLE estoque_consumos_comanda ADD CONSTRAINT estoque_consumo_comanda_positivo CHECK (quantidade > 0)');
    await knex.raw('CREATE TRIGGER estoque_consumo_imutavel BEFORE UPDATE OR DELETE ON estoque_consumos_comanda FOR EACH ROW EXECUTE FUNCTION estoque_impedir_mutacao_historico()');
}
export async function down(knex) {
    await knex.schema.dropTableIfExists('estoque_consumos_comanda');
}
