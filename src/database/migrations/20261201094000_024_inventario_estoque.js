export async function up(knex) {
    await knex.schema.createTable('estoque_inventarios',t=>{
        t.increments('id').primary();
        t.integer('usuario_id').notNullable().references('id').inTable('usuarios').onDelete('RESTRICT');
        t.string('chave',100).notNullable();
        t.string('status',20).notNullable().defaultTo('ABERTO');
        t.integer('versao').notNullable().defaultTo(1);
        t.text('observacao').nullable();
        t.text('motivo_encerramento').nullable();
        t.integer('encerrado_por').nullable().references('id').inTable('usuarios').onDelete('RESTRICT');
        t.integer('operacao_id').nullable().unique().references('id').inTable('estoque_operacoes').onDelete('RESTRICT');
        t.timestamp('criado_em',{useTz:true}).notNullable().defaultTo(knex.fn.now());
        t.timestamp('encerrado_em',{useTz:true}).nullable();
        t.unique(['usuario_id','chave']);
        t.index(['status','id']);
    });
    await knex.schema.createTable('estoque_inventarios_itens',t=>{
        t.integer('inventario_id').notNullable().references('id').inTable('estoque_inventarios').onDelete('RESTRICT');
        t.integer('item_estoque_id').notNullable().references('id').inTable('itens_estoque').onDelete('RESTRICT');
        t.string('nome_snapshot',160).notNullable();
        t.string('unidade_snapshot',10).notNullable();
        t.decimal('saldo_referencia',15,3).notNullable();
        t.integer('movimento_referencia_id').nullable().references('id').inTable('estoque_movimentacoes').onDelete('RESTRICT');
        t.decimal('contagem',15,3).nullable();
        t.integer('contado_por').nullable().references('id').inTable('usuarios').onDelete('RESTRICT');
        t.timestamp('contado_em',{useTz:true}).nullable();
        t.timestamp('referencia_em',{useTz:true}).notNullable().defaultTo(knex.fn.now());
        t.primary(['inventario_id','item_estoque_id']);
    });
    await knex.raw("ALTER TABLE estoque_inventarios ADD CONSTRAINT inventario_estado CHECK (status IN ('ABERTO','FINALIZADO','CANCELADO') AND versao > 0 AND ((status='ABERTO' AND encerrado_em IS NULL AND encerrado_por IS NULL AND operacao_id IS NULL) OR (status<>'ABERTO' AND encerrado_em IS NOT NULL AND encerrado_por IS NOT NULL)) AND (status='FINALIZADO' OR operacao_id IS NULL))");
    await knex.raw("ALTER TABLE estoque_inventarios_itens ADD CONSTRAINT inventario_contagens CHECK (saldo_referencia>=0 AND (contagem IS NULL OR contagem>=0) AND ((contagem IS NULL AND contado_em IS NULL AND contado_por IS NULL) OR (contagem IS NOT NULL AND contado_em IS NOT NULL AND contado_por IS NOT NULL)) AND (unidade_snapshot<>'UN' OR (saldo_referencia=trunc(saldo_referencia) AND (contagem IS NULL OR contagem=trunc(contagem)))))");
    await knex.raw(`CREATE FUNCTION estoque_proteger_inventario() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF OLD.status <> 'ABERTO' OR TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Inventario imutavel'; END IF;
            RETURN NEW;
        END;
    $$`);
    await knex.raw("CREATE TRIGGER inventario_proteger BEFORE UPDATE OR DELETE ON estoque_inventarios FOR EACH ROW EXECUTE FUNCTION estoque_proteger_inventario()");
    await knex.raw(`CREATE FUNCTION estoque_proteger_contagem() RETURNS trigger LANGUAGE plpgsql AS $$
        DECLARE estado text; inv integer;
        BEGIN
            IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Contagem nao pode ser excluida'; END IF;
            inv := NEW.inventario_id;
            IF TG_OP = 'UPDATE' AND (OLD.inventario_id <> NEW.inventario_id OR OLD.item_estoque_id <> NEW.item_estoque_id) THEN RAISE EXCEPTION 'Identidade da contagem imutavel'; END IF;
            SELECT status INTO estado FROM estoque_inventarios WHERE id=inv FOR UPDATE;
            IF estado IS DISTINCT FROM 'ABERTO' THEN RAISE EXCEPTION 'Inventario encerrado'; END IF;
            RETURN NEW;
        END;
    $$`);
    await knex.raw("CREATE TRIGGER inventario_contagem_proteger BEFORE INSERT OR UPDATE OR DELETE ON estoque_inventarios_itens FOR EACH ROW EXECUTE FUNCTION estoque_proteger_contagem()");
}
export async function down(knex) {
    if(await knex('estoque_inventarios').first())throw new Error('Rollback bloqueado: preserve inventários registrados.');
    await knex.schema.dropTableIfExists('estoque_inventarios_itens');
    await knex.schema.dropTableIfExists('estoque_inventarios');
    await knex.raw('DROP FUNCTION IF EXISTS estoque_proteger_contagem()');
    await knex.raw('DROP FUNCTION IF EXISTS estoque_proteger_inventario()');
}
