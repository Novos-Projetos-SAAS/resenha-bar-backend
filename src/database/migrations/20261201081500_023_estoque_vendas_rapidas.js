export async function up(knex) {
    await knex.schema.createTable('vendas_idempotencia', t=>{
        t.integer('usuario_id').notNullable().references('id').inTable('usuarios').onDelete('RESTRICT');
        t.string('chave',100).notNullable();
        t.string('request_hash',64).notNullable();
        t.integer('venda_id').notNullable().unique().references('id').inTable('vendas').onDelete('RESTRICT');
        t.primary(['usuario_id','chave']);
    });
    await knex.schema.createTable('estoque_consumos_venda', t=>{
        t.increments('id').primary();
        t.integer('venda_item_id').notNullable().references('id').inTable('vendas_itens').onDelete('RESTRICT');
        t.integer('item_estoque_id').notNullable().references('id').inTable('itens_estoque').onDelete('RESTRICT');
        t.integer('operacao_id').notNullable().references('id').inTable('estoque_operacoes').onDelete('RESTRICT');
        t.decimal('quantidade',15,3).notNullable();
        t.timestamp('criado_em',{useTz:true}).notNullable().defaultTo(knex.fn.now());
        t.unique(['venda_item_id','item_estoque_id']);
        t.index(['operacao_id']);
    });
    await knex.raw('ALTER TABLE estoque_consumos_venda ADD CONSTRAINT estoque_consumo_venda_positivo CHECK (quantidade > 0)');
    await knex.raw('CREATE TRIGGER estoque_consumo_venda_imutavel BEFORE UPDATE OR DELETE ON estoque_consumos_venda FOR EACH ROW EXECUTE FUNCTION estoque_impedir_mutacao_historico()');
    await knex.raw('CREATE TRIGGER venda_idempotencia_imutavel BEFORE UPDATE OR DELETE ON vendas_idempotencia FOR EACH ROW EXECUTE FUNCTION estoque_impedir_mutacao_historico()');
}
export async function down(knex) {
    const consumo=await knex('estoque_consumos_venda').first();
    const chaves=await knex('vendas_idempotencia').first();
    if(consumo||chaves)throw new Error('Rollback bloqueado: preserve os consumos e chaves de vendas já registrados.');
    await knex.schema.dropTableIfExists('estoque_consumos_venda');
    await knex.schema.dropTableIfExists('vendas_idempotencia');
}
