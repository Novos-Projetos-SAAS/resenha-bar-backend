import assert from 'node:assert/strict';
import test from 'node:test';

import { down, up } from '../../database/migrations/20260907100000_019_adaptar_pedidos_para_fluxo_admin.js';

function createKnexDouble({ possuiPedidosIncompativeis = false } = {}) {
    const calls = {
        columns: [],
        foreignKeys: [],
        indexes: [],
        droppedForeignKeys: [],
        droppedColumns: [],
        alteredTables: [],
        raw: []
    };

    const table = {
        integer(name) {
            const column = { name, type: 'integer', nullable: false };
            calls.columns.push(column);
            return {
                unsigned() { return this; },
                nullable() { column.nullable = true; return this; },
                notNullable() { column.nullable = false; return this; }
            };
        },
        string(name, length) {
            const column = { name, type: 'string', length, nullable: false };
            calls.columns.push(column);
            return {
                nullable() { column.nullable = true; return this; },
                notNullable() { column.nullable = false; return this; }
            };
        },
        foreign(columns) {
            const foreign = { columns };
            calls.foreignKeys.push(foreign);
            return {
                references(value) { foreign.references = value; return this; },
                inTable(value) { foreign.table = value; return this; },
                onDelete(value) { foreign.onDelete = value; return this; },
                onUpdate(value) { foreign.onUpdate = value; return this; }
            };
        },
        index(columns, name) { calls.indexes.push({ columns, name }); },
        dropIndex(columns, name) { calls.indexes.push({ columns, name, dropped: true }); },
        dropForeign(columns) { calls.droppedForeignKeys.push(columns); },
        dropColumn(name) { calls.droppedColumns.push(name); }
    };

    return {
        calls,
        schema: {
            alterTable(name, callback) {
                calls.alteredTables.push(name);
                callback(table);
                return Promise.resolve();
            }
        },
        raw(sql) {
            calls.raw.push(sql);
            if (/SELECT EXISTS/i.test(sql)) {
                return Promise.resolve({ rows: [{ possui_pedidos_incompativeis: possuiPedidosIncompativeis }] });
            }
            return Promise.resolve();
        }
    };
}

test('up adapts pedidos for administrative idempotency and down reverses it', async () => {
    const knexUp = createKnexDouble();

    await up(knexUp);

    assert.deepEqual(
        knexUp.calls.columns.map(({ name, type, length, nullable }) => [name, type, length, nullable].filter((value) => value !== undefined)),
        [
            ['usuario_id', 'integer', true],
            ['request_hash', 'string', 64, true]
        ]
    );
    assert.deepEqual(knexUp.calls.foreignKeys, [{
        columns: 'usuario_id',
        references: 'id',
        table: 'usuarios',
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE'
    }]);
    assert.deepEqual(knexUp.calls.indexes, [{
        columns: ['usuario_id', 'criado_em'],
        name: 'idx_pedidos_usuario_criado'
    }]);
    const sqlUp = knexUp.calls.raw.join('\n');
    assert.match(sqlUp, /ALTER COLUMN participante_id DROP NOT NULL/);
    assert.match(sqlUp, /ALTER COLUMN sessao_publica_id DROP NOT NULL/);
    assert.match(sqlUp, /CREATE UNIQUE INDEX IF NOT EXISTS uq_pedidos_usuario_idempotencia/);
    assert.match(sqlUp, /WHERE usuario_id IS NOT NULL/);

    const knexDown = createKnexDouble();
    await down(knexDown);

    assert.deepEqual(knexDown.calls.droppedForeignKeys, [['usuario_id']]);
    assert.deepEqual(knexDown.calls.droppedColumns, ['request_hash', 'usuario_id']);
    assert.match(knexDown.calls.raw[0], /SELECT EXISTS/i);
    assert.match(knexDown.calls.raw[1], /DROP INDEX IF EXISTS uq_pedidos_usuario_idempotencia/);
    assert.match(knexDown.calls.raw[2], /DROP INDEX IF EXISTS idx_pedidos_usuario_criado/);
    assert.match(knexDown.calls.raw.at(-1), /ALTER COLUMN participante_id SET NOT NULL/);
    assert.match(knexDown.calls.raw.at(-1), /ALTER COLUMN sessao_publica_id SET NOT NULL/);
});

test('down aborts before any schema mutation when administrative rows cannot be reversed safely', async () => {
    const knexDown = createKnexDouble({ possuiPedidosIncompativeis: true });

    await assert.rejects(
        down(knexDown),
        /rollback.*pedidos administrativos.*participante.*sess[aã]o p[uú]blica/i
    );

    assert.equal(knexDown.calls.raw.length, 1);
    assert.match(knexDown.calls.raw[0], /SELECT EXISTS/i);
    assert.doesNotMatch(knexDown.calls.raw[0], /\b(?:ALTER|DROP)\b/i);
    assert.deepEqual(knexDown.calls.alteredTables, []);
    assert.deepEqual(knexDown.calls.droppedForeignKeys, []);
    assert.deepEqual(knexDown.calls.droppedColumns, []);
});
