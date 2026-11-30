/**
 * Estruturas do autoatendimento público via QR Code.
 *
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function up(knex) {
    await knex.raw(`
        ALTER TYPE status_item_comanda
        ADD VALUE IF NOT EXISTS 'Pronto';
    `);

    await knex.schema.createTable('comanda_participantes', (table) => {
        table.increments('id').primary();
        table.integer('comanda_id').unsigned().notNullable();
        table.foreign('comanda_id')
            .references('id')
            .inTable('comandas')
            .onDelete('CASCADE')
            .onUpdate('CASCADE');
        table.string('nome', 80).notNullable();
        table.boolean('titular').notNullable().defaultTo(false);
        table.boolean('ativo').notNullable().defaultTo(true);
        table.timestamp('criado_em').notNullable().defaultTo(knex.fn.now());
        table.timestamp('atualizado_em').notNullable().defaultTo(knex.fn.now());

        table.index(['comanda_id', 'ativo'], 'idx_participantes_comanda_ativo');
    });

    await knex.schema.createTable('sessoes_publicas', (table) => {
        table.increments('id').primary();
        table.string('token_hash', 64).notNullable().unique();
        table.string('qr_token_hash', 64).notNullable();
        table.integer('mesa_id').unsigned().notNullable();
        table.foreign('mesa_id')
            .references('id')
            .inTable('mesas')
            .onDelete('CASCADE')
            .onUpdate('CASCADE');
        table.integer('comanda_id').unsigned().nullable();
        table.foreign('comanda_id')
            .references('id')
            .inTable('comandas')
            .onDelete('SET NULL')
            .onUpdate('CASCADE');
        table.integer('participante_id').unsigned().nullable();
        table.foreign('participante_id')
            .references('id')
            .inTable('comanda_participantes')
            .onDelete('SET NULL')
            .onUpdate('CASCADE');
        table.string('nome', 80).notNullable();
        table.boolean('acompanhamento_confirmado').notNullable().defaultTo(false);
        table.timestamp('expira_em').notNullable();
        table.timestamp('revogado_em').nullable();
        table.timestamp('criado_em').notNullable().defaultTo(knex.fn.now());
        table.timestamp('atualizado_em').notNullable().defaultTo(knex.fn.now());

        table.index(['mesa_id', 'revogado_em'], 'idx_sessoes_publicas_mesa');
        table.index(['comanda_id', 'revogado_em'], 'idx_sessoes_publicas_comanda');
        table.index(['participante_id'], 'idx_sessoes_publicas_participante');
    });

    await knex.schema.createTable('pedidos', (table) => {
        table.increments('id').primary();
        table.integer('comanda_id').unsigned().notNullable();
        table.foreign('comanda_id')
            .references('id')
            .inTable('comandas')
            .onDelete('CASCADE')
            .onUpdate('CASCADE');
        table.integer('participante_id').unsigned().notNullable();
        table.foreign('participante_id')
            .references('id')
            .inTable('comanda_participantes')
            .onDelete('RESTRICT')
            .onUpdate('CASCADE');
        table.integer('sessao_publica_id').unsigned().notNullable();
        table.foreign('sessao_publica_id')
            .references('id')
            .inTable('sessoes_publicas')
            .onDelete('RESTRICT')
            .onUpdate('CASCADE');
        table.string('idempotency_key', 80).notNullable();
        table.timestamp('criado_em').notNullable().defaultTo(knex.fn.now());

        table.unique(
            ['sessao_publica_id', 'idempotency_key'],
            { indexName: 'uq_pedidos_sessao_idempotencia' }
        );
        table.index(['comanda_id', 'criado_em'], 'idx_pedidos_comanda_criado');
        table.index(['participante_id', 'criado_em'], 'idx_pedidos_participante_criado');
    });

    await knex.schema.alterTable('itens_comanda', (table) => {
        table.integer('pedido_id').unsigned().nullable();
        table.foreign('pedido_id')
            .references('id')
            .inTable('pedidos')
            .onDelete('SET NULL')
            .onUpdate('CASCADE');
        table.string('produto_nome_snapshot', 100).nullable();
        table.index(['pedido_id'], 'idx_itens_comanda_pedido');
    });

    await knex.raw(`
        CREATE UNIQUE INDEX IF NOT EXISTS uq_comanda_ativa_por_mesa
        ON comandas (mesa_id)
        WHERE status IN ('Aberta', 'Aguardando Pagamento')
          AND deletado_em IS NULL;
    `);

    await knex.schema.alterTable('dados_empresa', (table) => {
        table.text('descricao_publica').nullable();
        table.string('logo_url', 500).nullable();
        table.string('capa_url', 500).nullable();
        table.string('whatsapp', 30).nullable();
        table.jsonb('horarios').nullable();
        table.string('mensagem_fechado', 255).nullable();
    });
}

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function down(knex) {
    await knex.schema.alterTable('dados_empresa', (table) => {
        table.dropColumn('mensagem_fechado');
        table.dropColumn('horarios');
        table.dropColumn('whatsapp');
        table.dropColumn('capa_url');
        table.dropColumn('logo_url');
        table.dropColumn('descricao_publica');
    });

    await knex.raw('DROP INDEX IF EXISTS uq_comanda_ativa_por_mesa;');

    await knex.schema.alterTable('itens_comanda', (table) => {
        table.dropIndex(['pedido_id'], 'idx_itens_comanda_pedido');
        table.dropForeign(['pedido_id']);
        table.dropColumn('produto_nome_snapshot');
        table.dropColumn('pedido_id');
    });

    await knex.schema.dropTableIfExists('pedidos');
    await knex.schema.dropTableIfExists('sessoes_publicas');
    await knex.schema.dropTableIfExists('comanda_participantes');

    await knex.raw(`
        UPDATE itens_comanda
        SET status_pedido = 'Preparando'
        WHERE status_pedido::text = 'Pronto';
    `);

    await knex.raw(`
        ALTER TABLE itens_comanda
        ALTER COLUMN status_pedido DROP DEFAULT;

        ALTER TYPE status_item_comanda RENAME TO status_item_comanda_com_pronto;
        CREATE TYPE status_item_comanda AS ENUM ('Pendente', 'Preparando', 'Entregue');

        ALTER TABLE itens_comanda
        ALTER COLUMN status_pedido TYPE status_item_comanda
        USING status_pedido::text::status_item_comanda;

        ALTER TABLE itens_comanda
        ALTER COLUMN status_pedido SET DEFAULT 'Pendente';

        DROP TYPE status_item_comanda_com_pronto;
    `);
}
