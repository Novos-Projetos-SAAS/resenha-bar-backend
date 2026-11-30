/**
 * Cria a tabela responsável pelos dados cadastrais do estabelecimento.
 *
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function up(knex) {
    await knex.schema.createTable('dados_empresa', (table) => {
        table.integer('id')
            .primary()
            .defaultTo(1);

        table.string('nome', 120)
            .notNullable();

        table.string('razao_social', 160)
            .notNullable();

        table.enu(
            'documento_tipo',
            ['cpf', 'cnpj'],
            {
                useNative: true,
                enumName: 'tipo_documento_empresa'
            }
        )
            .notNullable()
            .defaultTo('cnpj');

        table.string('documento', 14)
            .notNullable();

        table.string('contato', 20)
            .notNullable();

        table.string('endereco', 255)
            .notNullable();

        table.integer('alterado_por')
            .unsigned()
            .nullable();

        table.foreign('alterado_por')
            .references('id')
            .inTable('usuarios')
            .onDelete('SET NULL')
            .onUpdate('CASCADE');

        table.timestamp('criado_em')
            .notNullable()
            .defaultTo(knex.fn.now());

        table.timestamp('atualizado_em')
            .notNullable()
            .defaultTo(knex.fn.now());
    });

    await knex.raw(`
        ALTER TABLE dados_empresa
        ADD CONSTRAINT ck_dados_empresa_registro_unico
        CHECK (id = 1);
    `);

    await knex.raw(`
        CREATE TRIGGER tg_atualizar_data_de_modificacao_dados_empresa
        BEFORE UPDATE ON dados_empresa
        FOR EACH ROW
        EXECUTE PROCEDURE atualizar_data_de_modificacao();
    `);
}

/**
 * Remove a tabela e o tipo ENUM criados por esta migration.
 *
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function down(knex) {
    await knex.schema.dropTableIfExists('dados_empresa');

    await knex.raw(`
        DROP TYPE IF EXISTS tipo_documento_empresa;
    `);
}