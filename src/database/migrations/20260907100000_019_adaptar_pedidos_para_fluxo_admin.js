/**
 * Adapta pedidos para os fluxos administrativo e público.
 *
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function up(knex) {
    await knex.schema.alterTable('pedidos', (table) => {
        table.integer('usuario_id').unsigned().nullable();
        table.foreign('usuario_id')
            .references('id')
            .inTable('usuarios')
            .onDelete('SET NULL')
            .onUpdate('CASCADE');
        table.string('request_hash', 64).nullable();
        table.index(['usuario_id', 'criado_em'], 'idx_pedidos_usuario_criado');
    });

    await knex.raw(`
        ALTER TABLE pedidos
        ALTER COLUMN participante_id DROP NOT NULL,
        ALTER COLUMN sessao_publica_id DROP NOT NULL;

        CREATE UNIQUE INDEX IF NOT EXISTS uq_pedidos_usuario_idempotencia
        ON pedidos (usuario_id, idempotency_key)
        WHERE usuario_id IS NOT NULL;
    `);
}

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function down(knex) {
    const preflight = await knex.raw(`
        SELECT EXISTS (
            SELECT 1
            FROM pedidos
            WHERE participante_id IS NULL
               OR sessao_publica_id IS NULL
        ) AS possui_pedidos_incompativeis;
    `);
    if (preflight.rows?.[0]?.possui_pedidos_incompativeis) {
        throw new Error(
            'Não é possível executar o rollback: existem pedidos administrativos ou incompatíveis sem participante ou sessão pública. Nenhuma alteração de schema foi aplicada.'
        );
    }

    await knex.raw('DROP INDEX IF EXISTS uq_pedidos_usuario_idempotencia;');

    await knex.raw('DROP INDEX IF EXISTS idx_pedidos_usuario_criado;');

    await knex.schema.alterTable('pedidos', (table) => {
        table.dropForeign(['usuario_id']);
        table.dropColumn('request_hash');
        table.dropColumn('usuario_id');
    });

    await knex.raw(`
        ALTER TABLE pedidos
        ALTER COLUMN participante_id SET NOT NULL,
        ALTER COLUMN sessao_publica_id SET NOT NULL;
    `);
}
