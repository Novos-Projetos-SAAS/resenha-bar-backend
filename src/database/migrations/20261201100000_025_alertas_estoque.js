export async function up(knex){
    await knex.schema.alterTable('notificacoes',t=>{
        t.integer('item_estoque_id').nullable().references('id').inTable('itens_estoque').onDelete('RESTRICT');
    });
    await knex.raw("ALTER TABLE notificacoes ADD CONSTRAINT notificacao_estoque_tipo CHECK ((tipo IN ('ESTOQUE_BAIXO','ESTOQUE_ESGOTADO') AND item_estoque_id IS NOT NULL) OR (tipo NOT IN ('ESTOQUE_BAIXO','ESTOQUE_ESGOTADO') AND item_estoque_id IS NULL))");
    await knex.raw("CREATE UNIQUE INDEX uq_notificacao_estoque_pendente ON notificacoes(item_estoque_id) WHERE item_estoque_id IS NOT NULL AND resolvida_em IS NULL");
}
export async function down(knex){
    if(await knex('notificacoes').whereNotNull('item_estoque_id').first())throw new Error('Rollback bloqueado: preserve o histórico de alertas de estoque.');
    await knex.raw('DROP INDEX IF EXISTS uq_notificacao_estoque_pendente');
    await knex.raw('ALTER TABLE notificacoes DROP CONSTRAINT notificacao_estoque_tipo');
    await knex.schema.alterTable('notificacoes',t=>t.dropColumn('item_estoque_id'));
}
