// Preserva fornecedores antigos sem documento, exigindo identificação nas novas gravações.
export async function up(knex) {
    await knex.schema.alterTable('fornecedores', t => t.string('cpf', 11).unique().nullable());
    await knex.raw("ALTER TABLE fornecedores ADD CONSTRAINT fornecedor_cpf_formato CHECK (cpf IS NULL OR cpf ~ '^[0-9]{11}$')");
    await knex.raw("ALTER TABLE fornecedores ADD CONSTRAINT fornecedor_documento_obrigatorio CHECK (cpf IS NOT NULL OR cnpj IS NOT NULL) NOT VALID");
}
export async function down(knex) {
    if (await knex('fornecedores').whereNotNull('cpf').first()) throw new Error('Rollback bloqueado: preserve os CPFs cadastrados.');
    await knex.raw('ALTER TABLE fornecedores DROP CONSTRAINT fornecedor_documento_obrigatorio, DROP CONSTRAINT fornecedor_cpf_formato');
    await knex.schema.alterTable('fornecedores', t => t.dropColumn('cpf'));
}
