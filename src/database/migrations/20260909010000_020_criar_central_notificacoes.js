export async function up(knex) {
    await knex.schema.createTable('notificacoes', table => {
        table.increments('id').primary();
        table.string('tipo', 40).notNullable();
        table.string('titulo', 120).notNullable();
        table.string('mensagem', 255).notNullable();
        table.integer('pedido_id').unsigned().nullable().references('id').inTable('pedidos').onDelete('SET NULL').onUpdate('CASCADE');
        table.integer('comanda_id').unsigned().nullable().references('id').inTable('comandas').onDelete('SET NULL').onUpdate('CASCADE');
        table.integer('mesa_id').unsigned().nullable().references('id').inTable('mesas').onDelete('SET NULL').onUpdate('CASCADE');
        table.jsonb('dados').nullable();
        table.timestamp('resolvida_em').nullable();
        table.timestamp('criado_em').notNullable().defaultTo(knex.fn.now());
    });

    await knex.schema.createTable('notificacoes_usuarios', table => {
        table.integer('notificacao_id').unsigned().notNullable().references('id').inTable('notificacoes').onDelete('CASCADE').onUpdate('CASCADE');
        table.integer('usuario_id').unsigned().notNullable().references('id').inTable('usuarios').onDelete('CASCADE').onUpdate('CASCADE');
        table.timestamp('lida_em').nullable();
        table.timestamp('criado_em').notNullable().defaultTo(knex.fn.now());
        table.primary(['notificacao_id', 'usuario_id']);
        table.index(['usuario_id', 'criado_em'], 'idx_notificacoes_usuarios_usuario_criado');
    });

    await knex.schema.createTable('notificacoes_preferencias', table => {
        table.integer('usuario_id').unsigned().primary().references('id').inTable('usuarios').onDelete('CASCADE').onUpdate('CASCADE');
        table.boolean('notificacoes_ativas').notNullable().defaultTo(true);
        table.boolean('mostrar_badge').notNullable().defaultTo(true);
        table.boolean('mostrar_toast').notNullable().defaultTo(true);
        table.boolean('tocar_som').notNullable().defaultTo(true);
        table.timestamp('atualizado_em').notNullable().defaultTo(knex.fn.now());
    });

    await knex.raw(`CREATE UNIQUE INDEX uq_notificacoes_novo_pedido ON notificacoes (pedido_id) WHERE tipo = 'NOVO_PEDIDO' AND pedido_id IS NOT NULL;`);
    await knex.raw(`CREATE UNIQUE INDEX uq_notificacoes_pedido_pronto ON notificacoes (pedido_id) WHERE tipo = 'PEDIDO_PRONTO' AND pedido_id IS NOT NULL;`);
    await knex.raw(`CREATE UNIQUE INDEX uq_notificacoes_conta_solicitada ON notificacoes (comanda_id) WHERE tipo = 'CONTA_SOLICITADA' AND comanda_id IS NOT NULL;`);
}

export async function down(knex) {
    await knex.raw('DROP INDEX IF EXISTS uq_notificacoes_conta_solicitada;');
    await knex.raw('DROP INDEX IF EXISTS uq_notificacoes_pedido_pronto;');
    await knex.raw('DROP INDEX IF EXISTS uq_notificacoes_novo_pedido;');
    await knex.schema.dropTableIfExists('notificacoes_preferencias');
    await knex.schema.dropTableIfExists('notificacoes_usuarios');
    await knex.schema.dropTableIfExists('notificacoes');
}
