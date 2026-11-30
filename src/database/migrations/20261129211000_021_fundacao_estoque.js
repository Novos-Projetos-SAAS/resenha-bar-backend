// Fundação do estoque: saldos e histórico em unidade base, com três casas decimais.
export async function up(knex) {
    await knex.schema.createTable('fornecedores', t => {
        t.increments('id').primary();
        t.string('cnpj', 14).unique().nullable();
        t.string('nome', 160).notNullable();
        t.string('nome_fantasia', 160).nullable();
        t.string('telefone', 40).nullable();
        t.string('email', 160).nullable();
        t.string('contato', 120).nullable();
        t.string('inscricao_estadual', 40).nullable();
        t.jsonb('endereco').nullable();
        t.text('observacoes').nullable();
        t.boolean('ativo').notNullable().defaultTo(true);
        t.timestamp('criado_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
        t.timestamp('atualizado_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    });
    await knex.schema.createTable('categorias_estoque', t => {
        t.increments('id').primary();
        t.string('nome', 100).notNullable().unique();
        t.boolean('ativo').notNullable().defaultTo(true);
    });
    await knex.schema.createTable('itens_estoque', t => {
        t.increments('id').primary();
        t.string('nome', 160).notNullable();
        t.integer('categoria_id').nullable().references('id').inTable('categorias_estoque').onDelete('RESTRICT');
        t.integer('fornecedor_preferencial_id').nullable().references('id').inTable('fornecedores').onDelete('RESTRICT');
        t.string('codigo', 80).unique().nullable();
        t.string('codigo_barras', 80).unique().nullable();
        t.string('unidade', 10).notNullable();
        t.decimal('saldo', 15, 3).notNullable().defaultTo(0);
        t.decimal('estoque_minimo', 15, 3).notNullable().defaultTo(0);
        t.decimal('estoque_ideal', 15, 3).nullable();
        t.decimal('custo_unitario', 15, 4).nullable();
        t.boolean('ativo').notNullable().defaultTo(true);
        t.timestamp('criado_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
        t.timestamp('atualizado_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    });
    await knex.schema.createTable('estoque_embalagens', t => {
        t.increments('id').primary();
        t.integer('item_estoque_id').notNullable().references('id').inTable('itens_estoque').onDelete('RESTRICT');
        t.string('nome', 100).notNullable();
        t.decimal('fator', 15, 3).notNullable();
        t.boolean('ativo').notNullable().defaultTo(true);
        t.unique(['item_estoque_id', 'nome']);
    });
    await knex.schema.createTable('produtos_estoque', t => {
        t.integer('produto_id').notNullable().references('id').inTable('produtos').onDelete('RESTRICT');
        t.integer('item_estoque_id').notNullable().references('id').inTable('itens_estoque').onDelete('RESTRICT');
        t.decimal('quantidade', 15, 3).notNullable();
        t.primary(['produto_id', 'item_estoque_id']);
        t.index(['item_estoque_id']);
    });
    await knex.schema.createTable('estoque_operacoes', t => {
        t.increments('id').primary();
        t.string('tipo', 40).notNullable();
        t.string('chave_idempotencia', 160).notNullable().unique();
        t.string('request_hash', 64).notNullable();
        t.integer('usuario_id').nullable().references('id').inTable('usuarios').onDelete('RESTRICT');
        t.integer('fornecedor_id').nullable().references('id').inTable('fornecedores').onDelete('RESTRICT');
        t.integer('operacao_original_id').nullable().references('id').inTable('estoque_operacoes').onDelete('RESTRICT');
        t.string('origem_tipo', 40).nullable();
        t.string('origem_referencia', 160).nullable();
        t.text('motivo').nullable();
        t.timestamp('ocorrido_em', { useTz: true }).notNullable();
        t.timestamp('criado_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
        t.index(['fornecedor_id', 'criado_em']);
        t.index(['origem_tipo', 'origem_referencia']);
    });
    await knex.schema.createTable('estoque_movimentacoes', t => {
        t.increments('id').primary();
        t.integer('operacao_id').notNullable().references('id').inTable('estoque_operacoes').onDelete('RESTRICT');
        t.integer('item_estoque_id').notNullable().references('id').inTable('itens_estoque').onDelete('RESTRICT');
        t.decimal('saldo_anterior', 15, 3).notNullable();
        t.decimal('quantidade', 15, 3).notNullable();
        t.decimal('saldo_posterior', 15, 3).notNullable();
        t.string('nome_item_snapshot', 160).notNullable();
        t.string('unidade_snapshot', 10).notNullable();
        t.timestamp('criado_em', { useTz: true }).notNullable().defaultTo(knex.fn.now());
        t.unique(['operacao_id', 'item_estoque_id']);
        t.index(['item_estoque_id', 'id']);
    });
    await knex.raw(`ALTER TABLE fornecedores ADD CONSTRAINT fornecedores_cnpj_formato CHECK (cnpj IS NULL OR cnpj ~ '^[A-Z0-9]{12}[0-9]{2}$')`);
    await knex.raw(`ALTER TABLE itens_estoque ADD CONSTRAINT estoque_item_valores CHECK (
        unidade IN ('UN','KG','G','L','ML') AND saldo >= 0 AND estoque_minimo >= 0
        AND (estoque_ideal IS NULL OR estoque_ideal >= estoque_minimo)
        AND (custo_unitario IS NULL OR custo_unitario >= 0)
        AND (unidade <> 'UN' OR (saldo = trunc(saldo) AND estoque_minimo = trunc(estoque_minimo) AND (estoque_ideal IS NULL OR estoque_ideal = trunc(estoque_ideal))))
    )`);
    await knex.raw('ALTER TABLE estoque_embalagens ADD CONSTRAINT estoque_embalagem_fator CHECK (fator > 0)');
    await knex.raw('ALTER TABLE produtos_estoque ADD CONSTRAINT estoque_ficha_quantidade CHECK (quantidade > 0)');
    await knex.raw(`ALTER TABLE estoque_operacoes ADD CONSTRAINT estoque_operacao_tipo CHECK (
        tipo IN ('INICIAL','COMPRA','VENDA_RAPIDA','PEDIDO_COMANDA','PEDIDO_QR','PERDA','VENCIMENTO','CONSUMO_INTERNO','CORTESIA','DEVOLUCAO_FORNECEDOR','ESTORNO','AJUSTE')
    )`);
    await knex.raw(`ALTER TABLE estoque_movimentacoes ADD CONSTRAINT estoque_movimento_saldos CHECK (
        quantidade <> 0 AND saldo_anterior >= 0 AND saldo_posterior >= 0
        AND saldo_anterior + quantidade = saldo_posterior
        AND (unidade_snapshot <> 'UN' OR (quantidade = trunc(quantidade) AND saldo_anterior = trunc(saldo_anterior) AND saldo_posterior = trunc(saldo_posterior)))
    )`);
    await knex.raw(`CREATE FUNCTION estoque_impedir_mutacao_historico() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'Historico de estoque imutavel; registre uma compensacao'; END;
    $$`);
    for (const tabela of ['estoque_operacoes', 'estoque_movimentacoes']) {
        await knex.raw(`CREATE TRIGGER estoque_historico_imutavel BEFORE UPDATE OR DELETE ON ${tabela}
            FOR EACH ROW EXECUTE FUNCTION estoque_impedir_mutacao_historico()`);
    }
}

export async function down(knex) {
    for (const tabela of ['estoque_movimentacoes', 'estoque_operacoes', 'produtos_estoque', 'estoque_embalagens', 'itens_estoque', 'categorias_estoque', 'fornecedores']) {
        await knex.schema.dropTableIfExists(tabela);
    }
    await knex.raw('DROP FUNCTION IF EXISTS estoque_impedir_mutacao_historico()');
}
