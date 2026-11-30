/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function up(knex) {
    // Criação da função para atualizar o campo atualizado_em
    await knex.raw(`
        CREATE OR REPLACE FUNCTION atualizar_data_de_modificacao()
        RETURNS TRIGGER AS $$
        BEGIN
            NEW.atualizado_em = NOW();
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
    `);

    // 2. Criando as Triggers para cada tabela do sistema de comandas
    const tabelas = [
        'cargos',
        'usuarios',
        'status_loja',
        'categorias_produtos',
        'produtos',
        'mesas',
        'comandas',
        'itens_comanda',
        'metodos_pagamento'
    ];

    for (const tabela of tabelas) {
        await knex.raw(`
            CREATE TRIGGER tg_atualizar_data_de_modificacao_${tabela}
            BEFORE UPDATE ON ${tabela}
            FOR EACH ROW
            EXECUTE PROCEDURE atualizar_data_de_modificacao();
        `);
    }
};

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export async function down(knex) {
    // Dropando as triggers de todas as tabelas na ordem
    const tabelas = [
        'cargos',
        'usuarios',
        'status_loja',
        'categorias_produtos',
        'produtos',
        'mesas',
        'comandas',
        'itens_comanda',
        'metodos_pagamento'
    ];

    for (const tabela of tabelas) {
        await knex.raw(`DROP TRIGGER IF EXISTS tg_atualizar_data_de_modificacao_${tabela} ON ${tabela};`);
    }

    // Dropando a função por último
    await knex.raw(`DROP FUNCTION IF EXISTS atualizar_data_de_modificacao();`);
};
