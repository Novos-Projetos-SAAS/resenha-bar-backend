/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */

export async function up(knex) {
    await knex.raw(`

        DROP TRIGGER IF EXISTS tg_atualizar_data_de_modificacao_metodos_pagamento ON metodos_pagamento;

        CREATE TRIGGER tg_atualizar_data_de_modificacao_metodos_pagamento
        BEFORE UPDATE ON metodos_pagamento
        FOR EACH ROW
        EXECUTE PROCEDURE atualizar_data_de_modificacao();
    `);
}
/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */

export async function down(knex) {
    await knex.raw(`DROP TRIGGER IF EXISTS tg_atualizar_data_de_modificacao_metodos_pagamento ON metodos_pagamento;`);
}