/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function up(knex) {
    const existe = await knex.schema.hasTable("vendas_pagamentos");

    if (!existe) {
        await knex.schema.createTable("vendas_pagamentos", table => {
            table.increments("id").primary();
            table.integer("venda_id").unsigned().notNullable().references("id").inTable("vendas").onDelete("CASCADE").onUpdate("CASCADE");
            table.integer("metodo_pagamento_id").unsigned().nullable().references("id").inTable("metodos_pagamento").onDelete("SET NULL").onUpdate("CASCADE");
            table.string("metodo_pagamento_nome", 100).notNullable();
            table.decimal("valor", 10, 2).notNullable();
            table.decimal("valor_recebido", 10, 2).nullable();
            table.decimal("troco", 10, 2).notNullable().defaultTo(0);
            table.timestamp("criado_em").notNullable().defaultTo(knex.fn.now());
            table.index("venda_id");
            table.index("metodo_pagamento_id");
            table.index("metodo_pagamento_nome");
        });
    }

    await knex.raw(`
        INSERT INTO vendas_pagamentos (
            venda_id,
            metodo_pagamento_id,
            metodo_pagamento_nome,
            valor,
            valor_recebido,
            troco,
            criado_em
        )
        SELECT
            v.id,
            mp.id,
            v.metodo_pagamento,
            v.valor_total,
            v.valor_recebido,
            COALESCE(v.troco, 0),
            COALESCE(v.finalizado_em, v.criado_em, NOW())
        FROM vendas v
        LEFT JOIN metodos_pagamento mp ON LOWER(mp.nome) = LOWER(v.metodo_pagamento)
        WHERE v.deletado_em IS NULL
        AND NOT EXISTS (
            SELECT 1 FROM vendas_pagamentos vp WHERE vp.venda_id = v.id
        );
    `);
}

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function down(knex) {
    await knex.schema.dropTableIfExists("vendas_pagamentos");
}
