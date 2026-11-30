# Central de Notificações Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implementar uma Central de Notificações administrativa persistente, segura e em tempo real para Novo pedido, Pedido pronto e Conta solicitada, com leitura por usuário, resolução global e preferências sincronizadas entre dispositivos.

**Architecture:** Persistir uma notificação global e materializar os destinatários em `notificacoes_usuarios` no momento do evento. A API HTTP será a fonte de verdade para histórico, badge, leitura e preferências; o Socket.IO autenticado manterá múltiplos dispositivos do mesmo usuário sincronizados pela sala `usuario:{id}`. A criação/resolução de notificações acontecerá somente depois do commit da ação de negócio e qualquer falha nesse subsistema será absorvida e registrada sem reverter o pedido, a mudança de status ou o fechamento da comanda.

**Tech Stack:** Node.js ESM, Express 5, Knex/PostgreSQL, Socket.IO, `node:test`; Next.js 16, React 19, Axios, React Hot Toast, Lucide React, CSS Modules.

**Spec:** `docs/superpowers/specs/2026-09-09-central-notificacoes-design.md`

## Global Constraints

- Branch alvo backend e frontend: `feature/mvp-public-qr-flow`.
- JavaScript, sem TypeScript.
- Não implementar Web Push, service worker, subscription de push, outbox, worker ou fila dedicada nesta etapa.
- Não criar nova permissão `notificacoes.visualizar` no MVP.
- A Central é exclusiva para usuários autenticados no painel administrativo; o fluxo público QR não recebe notificações administrativas.
- A API HTTP é a fonte de verdade; Socket.IO apenas sincroniza estado e entrega eventos novos com baixa latência.
- `usuario_id` sempre vem do JWT no backend; nunca confiar em `usuario_id` vindo do cliente.
- `NOVO_PEDIDO` materializa usuários com `cozinha.fila`.
- `PEDIDO_PRONTO` materializa usuários com `comandas.listar`.
- `CONTA_SOLICITADA` materializa usuários com `comandas.fechar` OU `caixas.visualizar`.
- Destinatários ficam congelados no momento do evento; mudanças futuras de permissão não alteram notificações antigas.
- `NOVO_PEDIDO` é único por `pedido_id` e resolve quando algum item ativo do pedido entra em preparação.
- `PEDIDO_PRONTO` é único por `pedido_id`, nasce quando nenhum item ativo permanece `Pendente` ou `Preparando` e resolve quando todos os itens ativos ficam `Entregue`.
- `CONTA_SOLICITADA` é única por `comanda_id` e resolve quando a comanda fica `Paga` ou `Cancelada`.
- Itens com `deletado_em` não participam das decisões de Pedido pronto.
- Histórico de interface: últimos 30 dias; registros antigos não são apagados automaticamente.
- Badge: somente notificações materializadas para o usuário, não lidas e não resolvidas; o frontend ainda respeita `mostrar_badge`.
- Preferências por usuário: `notificacoes_ativas`, `mostrar_badge`, `mostrar_toast`, `tocar_som`; ausência de linha equivale a todas `true`.
- Preferências controlam alerta, nunca a persistência do histórico.
- Login/F5/reconexão carregam estado pela API e nunca reproduzem backlog em toast ou som.
- Toast é suprimido quando o usuário já está na tela diretamente relacionada; o som continua permitido conforme preferência.
- Som usa cooldown aproximado de 3 segundos sem consolidar registros de notificação.
- Falha na persistência/emissão de notificação nunca reverte uma operação de negócio já confirmada.
- Não aplicar migrations automaticamente em banco não descartável durante validação automatizada.
- Todo comportamento novo segue RED → GREEN → REFACTOR e cada tarefa termina com testes verdes antes do commit.

---

## File map

### Backend — `Novos-Projetos-SAAS/comandas-lanchonete-backend`

**Create**
- `src/database/migrations/20260909010000_020_criar_central_notificacoes.js`
- `src/modules/notificacoes/notificacoes.constants.js`
- `src/modules/notificacoes/notificacoes.repository.js`
- `src/modules/notificacoes/notificacoes.service.js`
- `src/modules/notificacoes/notificacoes.service.test.js`
- `src/modules/notificacoes/notificacoes.controller.js`
- `src/modules/notificacoes/notificacoes.controller.test.js`
- `src/modules/notificacoes/notificacoes.routes.js`
- `src/modules/notificacoes/notificacoes.routes.test.js`
- `src/modules/notificacoes/notificacoes.realtime.js`
- `src/modules/notificacoes/notificacoes.realtime.test.js`
- `src/realtime/admin-socket-auth.js`
- `src/realtime/admin-socket-auth.test.js`

**Modify**
- `src/routes/index.js`
- `src/socket.js`
- `src/modules/pedidos/pedidos.service.js`
- `src/modules/pedidos/pedidos.service.test.js`
- `src/modules/itens-comanda/itens-comanda.service.js`
- `src/modules/comandas/comandas.service.js`

### Frontend — `Novos-Projetos-SAAS/comandas-lanchonete-frontend`

**Create**
- `comandas-lanchonete-frontend/src/lib/notifications.mjs`
- `comandas-lanchonete-frontend/src/lib/notifications.test.mjs`
- `comandas-lanchonete-frontend/src/lib/notification-sound.mjs`
- `comandas-lanchonete-frontend/src/lib/notification-sound.test.mjs`
- `comandas-lanchonete-frontend/src/services/notificacoes.service.js`
- `comandas-lanchonete-frontend/src/contexts/NotificationsContext.jsx`
- `comandas-lanchonete-frontend/src/hooks/useNotifications.js`
- `comandas-lanchonete-frontend/src/components/notifications/NotificationBell.jsx`
- `comandas-lanchonete-frontend/src/components/notifications/NotificationBell.module.css`
- `comandas-lanchonete-frontend/src/app/admin/notificacoes/page.jsx`
- `comandas-lanchonete-frontend/src/app/admin/notificacoes/page.module.css`

**Modify**
- `comandas-lanchonete-frontend/src/components/layouts/adminLayoutClient/AdminLayoutClient.jsx`
- `comandas-lanchonete-frontend/src/components/header/Header.jsx`
- `comandas-lanchonete-frontend/src/components/header/Header.module.css`

---

### Task 1: Schema, constantes e regras de persistência

**Files:**
- Create: `src/database/migrations/20260909010000_020_criar_central_notificacoes.js`
- Create: `src/modules/notificacoes/notificacoes.constants.js`
- Create: `src/modules/notificacoes/notificacoes.service.test.js`
- Create: `src/modules/notificacoes/notificacoes.repository.js`
- Create: `src/modules/notificacoes/notificacoes.service.js`

**Interfaces:**
- Produces: `TIPOS_NOTIFICACAO`, `PERMISSOES_POR_TIPO`, `PREFERENCIAS_PADRAO`.
- Produces: `notificacoesRepository.buscarDestinatariosPorPermissoes(executor, permissoes)`.
- Produces: `notificacoesRepository.criarNotificacao(executor, dados)`.
- Produces: `notificacoesRepository.materializarDestinatarios(executor, notificacaoId, usuarioIds)`.
- Produces: `notificacoesRepository.buscarPorChaveLogica(executor, { tipo, pedidoId, comandaId })`.
- Produces: `NotificacoesService.criarEvento({ tipo, pedidoId, comandaId, mesaId, titulo, mensagem, dados })`.

- [ ] **Step 1: Escrever o teste RED do núcleo de criação e destinatários**

Criar `src/modules/notificacoes/notificacoes.service.test.js` com um fake repository explícito:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { NotificacoesService } from './notificacoes.service.js';
import { TIPOS_NOTIFICACAO } from './notificacoes.constants.js';

function criarHarness(overrides = {}) {
    const calls = [];
    const repository = {
        buscarPorChaveLogica: async () => null,
        buscarDestinatariosPorPermissoes: async (_db, permissoes) => {
            calls.push(['permissoes', permissoes]);
            return [11, 22];
        },
        criarNotificacao: async (_db, dados) => {
            calls.push(['criar', dados]);
            return { id: 501, ...dados, criado_em: '2026-09-09T00:00:00.000Z' };
        },
        materializarDestinatarios: async (_db, id, usuarios) => {
            calls.push(['destinatarios', id, usuarios]);
        },
        ...overrides
    };
    const connection = { transaction: async callback => callback({}) };
    const realtime = { emitirNova: async payload => calls.push(['emitir', payload.id]) };
    return { service: new NotificacoesService({ repository, connection, realtime }), calls };
}

test('novo pedido materializa cozinha.fila e emite após persistir', async () => {
    const { service, calls } = criarHarness();
    const result = await service.criarEvento({
        tipo: TIPOS_NOTIFICACAO.NOVO_PEDIDO,
        pedidoId: 70,
        comandaId: 9,
        mesaId: 3,
        titulo: 'Novo pedido',
        mensagem: 'Mesa 4 · 3 itens',
        dados: { quantidade_itens: 3 }
    });

    assert.equal(result.id, 501);
    assert.deepEqual(calls[0], ['permissoes', ['cozinha.fila']]);
    assert.deepEqual(calls[2], ['destinatarios', 501, [11, 22]]);
    assert.deepEqual(calls[3], ['emitir', 501]);
});

test('dedupe retorna notificação existente sem materializar novamente', async () => {
    const existente = { id: 99, tipo: 'NOVO_PEDIDO', pedido_id: 70 };
    const { service, calls } = criarHarness({
        buscarPorChaveLogica: async () => existente
    });
    const result = await service.criarEvento({ tipo: 'NOVO_PEDIDO', pedidoId: 70 });
    assert.equal(result.id, 99);
    assert.deepEqual(calls, []);
});
```

- [ ] **Step 2: Rodar RED**

Run:

```bash
node --test src/modules/notificacoes/notificacoes.service.test.js
```

Expected: FAIL por módulos inexistentes.

- [ ] **Step 3: Criar constantes explícitas**

Criar `notificacoes.constants.js`:

```js
export const TIPOS_NOTIFICACAO = Object.freeze({
    NOVO_PEDIDO: 'NOVO_PEDIDO',
    PEDIDO_PRONTO: 'PEDIDO_PRONTO',
    CONTA_SOLICITADA: 'CONTA_SOLICITADA'
});

export const PERMISSOES_POR_TIPO = Object.freeze({
    NOVO_PEDIDO: ['cozinha.fila'],
    PEDIDO_PRONTO: ['comandas.listar'],
    CONTA_SOLICITADA: ['comandas.fechar', 'caixas.visualizar']
});

export const PREFERENCIAS_PADRAO = Object.freeze({
    notificacoes_ativas: true,
    mostrar_badge: true,
    mostrar_toast: true,
    tocar_som: true
});
```

- [ ] **Step 4: Implementar migration 020**

A migration deve criar:

```js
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
```

Não executar `knex migrate:latest` automaticamente contra banco não descartável.

- [ ] **Step 5: Implementar repository mínimo**

`buscarDestinatariosPorPermissoes` deve usar `permissoes_usuarios` + `permissoes`, retornar IDs distintos e não consultar cargo/role:

```js
async buscarDestinatariosPorPermissoes(executor, permissoes) {
    const rows = await executor('permissoes_usuarios as pu')
        .join('permissoes as p', 'pu.permissao_id', 'p.id')
        .whereIn('p.nome', permissoes)
        .distinct('pu.usuario_id');
    return rows.map(row => Number(row.usuario_id));
}
```

`buscarPorChaveLogica` deve consultar por `tipo + pedido_id` para tipos de pedido e `tipo + comanda_id` para conta. `criarNotificacao` deve retornar a linha inserida. `materializarDestinatarios` usa `onConflict(['notificacao_id', 'usuario_id']).ignore()`.

- [ ] **Step 6: Implementar `NotificacoesService.criarEvento`**

O método deve:

```js
async criarEvento(entrada) {
    const existente = await this.repository.buscarPorChaveLogica(this.connection, entrada);
    if (existente) return existente;

    const permissoes = PERMISSOES_POR_TIPO[entrada.tipo];
    if (!permissoes) throw new Error(`Tipo de notificação inválido: ${entrada.tipo}`);

    let criada;
    try {
        criada = await this.connection.transaction(async trx => {
            const destinatarios = await this.repository.buscarDestinatariosPorPermissoes(trx, permissoes);
            const notificacao = await this.repository.criarNotificacao(trx, normalizarEntrada(entrada));
            await this.repository.materializarDestinatarios(trx, notificacao.id, destinatarios);
            return { ...notificacao, destinatarios };
        });
    } catch (error) {
        if (error?.code !== '23505') throw error;
        criada = await this.repository.buscarPorChaveLogica(this.connection, entrada);
    }

    if (criada) await this.realtime.emitirNova(criada);
    return criada;
}
```

`normalizarEntrada` deve exigir `titulo` e `mensagem` apenas para criação nova; o caminho de dedupe pode retornar antes. IDs inválidos devem virar erro 400 por `lancarErro`.

- [ ] **Step 7: Rodar GREEN + sintaxe da migration**

```bash
node --test src/modules/notificacoes/notificacoes.service.test.js
node --check src/database/migrations/20260909010000_020_criar_central_notificacoes.js
```

Expected: PASS.

- [ ] **Step 8: Commit backend**

```bash
git add src/database/migrations/20260909010000_020_criar_central_notificacoes.js src/modules/notificacoes
 git commit -m "feat: adiciona persistencia de notificacoes"
```

---

### Task 2: Histórico, badge, leitura e preferências no backend

**Files:**
- Modify: `src/modules/notificacoes/notificacoes.repository.js`
- Modify: `src/modules/notificacoes/notificacoes.service.js`
- Modify: `src/modules/notificacoes/notificacoes.service.test.js`

**Interfaces:**
- Produces: `listarDoUsuario(usuarioId, filtros)`.
- Produces: `obterResumo(usuarioId)`.
- Produces: `marcarLida(usuarioId, notificacaoId)`.
- Produces: `marcarTodasLidas(usuarioId)`.
- Produces: `obterPreferencias(usuarioId)`.
- Produces: `salvarPreferencias(usuarioId, preferencias)`.

- [ ] **Step 1: Adicionar testes RED de isolamento, badge e preferências**

Adicionar ao teste do serviço:

```js
test('marcar lida usa sempre o usuario autenticado e rejeita relação ausente', async () => {
    const repository = {
        marcarLida: async (_db, usuarioId, notificacaoId) =>
            usuarioId === 5 && notificacaoId === 9 ? { notificacao_id: 9, usuario_id: 5, lida_em: 'agora' } : null
    };
    const service = new NotificacoesService({ repository, connection: {} });
    assert.equal((await service.marcarLida(5, 9)).usuario_id, 5);
    await assert.rejects(() => service.marcarLida(5, 999), error => error.statusCode === 404);
});

test('preferências ausentes retornam todas ligadas', async () => {
    const service = new NotificacoesService({
        repository: { obterPreferencias: async () => null },
        connection: {}
    });
    assert.deepEqual(await service.obterPreferencias(7), {
        notificacoes_ativas: true,
        mostrar_badge: true,
        mostrar_toast: true,
        tocar_som: true
    });
});

test('preferências aceitam somente booleanos', async () => {
    const service = new NotificacoesService({ repository: {}, connection: {} });
    await assert.rejects(
        () => service.salvarPreferencias(7, { mostrar_badge: 'sim' }),
        error => error.statusCode === 400
    );
});
```

- [ ] **Step 2: Rodar RED**

```bash
node --test src/modules/notificacoes/notificacoes.service.test.js
```

Expected: FAIL por métodos ainda ausentes.

- [ ] **Step 3: Implementar consultas de usuário**

`listarDoUsuario` deve partir de `notificacoes_usuarios as nu`, juntar `notificacoes as n`, filtrar `nu.usuario_id`, aplicar `n.criado_em >= now - 30 days`, ordenar por `n.criado_em desc` e aceitar somente estes filtros normalizados:

```js
const ESTADOS = new Set(['todas', 'nao_lidas', 'pendentes', 'resolvidas']);
const TIPOS = new Set(['NOVO_PEDIDO', 'PEDIDO_PRONTO', 'CONTA_SOLICITADA']);
```

Regras SQL:

```js
if (estado === 'nao_lidas') query.whereNull('nu.lida_em');
if (estado === 'pendentes') query.whereNull('n.resolvida_em');
if (estado === 'resolvidas') query.whereNotNull('n.resolvida_em');
if (tipo) query.where('n.tipo', tipo);
```

Retorno mínimo por item:

```js
{
    id,
    tipo,
    titulo,
    mensagem,
    pedido_id,
    comanda_id,
    mesa_id,
    dados,
    resolvida_em,
    criado_em,
    lida_em
}
```

- [ ] **Step 4: Implementar resumo e leitura**

`obterResumo` conta somente `nu.usuario_id = ?`, `nu.lida_em IS NULL` e `n.resolvida_em IS NULL`, ainda dentro dos últimos 30 dias.

`marcarLida` deve atualizar exclusivamente a linha `(notificacao_id, usuario_id)` e nunca aceitar `usuario_id` externo. `marcarTodasLidas` atualiza todas as relações não lidas daquele usuário, independentemente do filtro da UI.

- [ ] **Step 5: Implementar preferências com upsert**

Normalizar exatamente os quatro booleanos e mesclar campos ausentes com o estado efetivo atual:

```js
const CAMPOS = ['notificacoes_ativas', 'mostrar_badge', 'mostrar_toast', 'tocar_som'];
for (const [campo, valor] of Object.entries(entrada)) {
    if (!CAMPOS.includes(campo) || typeof valor !== 'boolean') {
        lancarErro('Preferências de notificação inválidas.', 400);
    }
}
```

Persistir por `usuario_id` com upsert e atualizar `atualizado_em`.

- [ ] **Step 6: Rodar GREEN**

```bash
node --test src/modules/notificacoes/notificacoes.service.test.js
```

Expected: PASS.

- [ ] **Step 7: Commit backend**

```bash
git add src/modules/notificacoes/notificacoes.repository.js src/modules/notificacoes/notificacoes.service.js src/modules/notificacoes/notificacoes.service.test.js
git commit -m "feat: adiciona leitura e preferencias de notificacoes"
```

---

### Task 3: API HTTP da Central

**Files:**
- Create: `src/modules/notificacoes/notificacoes.controller.js`
- Create: `src/modules/notificacoes/notificacoes.controller.test.js`
- Create: `src/modules/notificacoes/notificacoes.routes.js`
- Create: `src/modules/notificacoes/notificacoes.routes.test.js`
- Modify: `src/routes/index.js`

**Interfaces:**
- Produces: `GET /api/notificacoes`.
- Produces: `GET /api/notificacoes/resumo`.
- Produces: `PATCH /api/notificacoes/:id/lida`.
- Produces: `PATCH /api/notificacoes/lidas`.
- Produces: `GET /api/notificacoes/preferencias`.
- Produces: `PUT /api/notificacoes/preferencias`.

- [ ] **Step 1: Escrever testes RED do controller**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { criarNotificacoesController } from './notificacoes.controller.js';

function resFake() {
    return {
        statusCode: 200,
        body: null,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; }
    };
}

test('listar deriva usuario do JWT e ignora usuario_id da query', async () => {
    let capturado;
    const controller = criarNotificacoesController({
        listarDoUsuario: async (usuarioId, filtros) => (capturado = { usuarioId, filtros }, [])
    });
    const req = { usuario: { id: 8 }, query: { usuario_id: 999, estado: 'nao_lidas' } };
    const res = resFake();
    await controller.listar(req, res, assert.fail);
    assert.equal(capturado.usuarioId, 8);
    assert.equal(capturado.filtros.estado, 'nao_lidas');
});

test('marcar lida usa req.usuario.id', async () => {
    let capturado;
    const controller = criarNotificacoesController({
        marcarLida: async (usuarioId, id) => (capturado = { usuarioId, id }, { id })
    });
    const req = { usuario: { id: 4 }, params: { id: '12' } };
    const res = resFake();
    await controller.marcarLida(req, res, assert.fail);
    assert.deepEqual(capturado, { usuarioId: 4, id: 12 });
});
```

- [ ] **Step 2: Rodar RED**

```bash
node --test src/modules/notificacoes/notificacoes.controller.test.js
```

Expected: FAIL por controller inexistente.

- [ ] **Step 3: Implementar controller**

Todos os métodos extraem `Number(req.usuario.id)` e delegam ao service. Respostas:

```js
listar -> 200 { notificacoes, paginacao }
resumo -> 200 { nao_lidas_pendentes }
marcarLida -> 200 { notificacao }
marcarTodasLidas -> 200 { atualizadas }
obterPreferencias -> 200 { preferencias }
salvarPreferencias -> 200 { preferencias }
```

Erros devem ir para `next(error)`.

- [ ] **Step 4: Escrever e rodar teste RED das rotas**

O teste deve inspecionar a ordem da stack e provar que `verificarToken` vem antes de qualquer handler. Não adicionar `checkPermission`, pois não existe permissão nova para acessar a própria Central.

```bash
node --test src/modules/notificacoes/notificacoes.routes.test.js
```

Expected: FAIL enquanto a rota não existir.

- [ ] **Step 5: Implementar rotas e montagem**

`notificacoes.routes.js`:

```js
const router = Router();
router.use(verificarToken);
router.get('/', controller.listar);
router.get('/resumo', controller.resumo);
router.patch('/lidas', controller.marcarTodasLidas);
router.get('/preferencias', controller.obterPreferencias);
router.put('/preferencias', controller.salvarPreferencias);
router.patch('/:id/lida', controller.marcarLida);
export default router;
```

Em `src/routes/index.js`:

```js
import rotasNotificacoes from '../modules/notificacoes/notificacoes.routes.js';
// ...
routes.use('/notificacoes', rotasNotificacoes);
```

- [ ] **Step 6: Rodar GREEN**

```bash
node --test src/modules/notificacoes/notificacoes.controller.test.js src/modules/notificacoes/notificacoes.routes.test.js
```

Expected: PASS.

- [ ] **Step 7: Commit backend**

```bash
git add src/modules/notificacoes/notificacoes.controller.js src/modules/notificacoes/notificacoes.controller.test.js src/modules/notificacoes/notificacoes.routes.js src/modules/notificacoes/notificacoes.routes.test.js src/routes/index.js
git commit -m "feat: expoe api da central de notificacoes"
```

---

### Task 4: Socket.IO administrativo autenticado e salas por usuário

**Files:**
- Create: `src/realtime/admin-socket-auth.js`
- Create: `src/realtime/admin-socket-auth.test.js`
- Create: `src/modules/notificacoes/notificacoes.realtime.js`
- Create: `src/modules/notificacoes/notificacoes.realtime.test.js`
- Modify: `src/socket.js`
- Modify: `src/modules/notificacoes/notificacoes.service.js`

**Interfaces:**
- Produces: `autenticarUsuarioSocket(socket, opcoes)`.
- Produces: `salaUsuario(usuarioId)`.
- Produces: `emitirNova(notificacao)`, `emitirLeitura(usuarioId, payload)`, `emitirResolucao(notificacao)`, `emitirPreferencias(usuarioId, preferencias)`.

- [ ] **Step 1: Escrever testes RED de autenticação e isolamento de sala**

`admin-socket-auth.test.js` deve cobrir cookie e Bearer:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { autenticarUsuarioSocket, salaUsuario } from './admin-socket-auth.js';

test('autentica cookie token e deriva sala do payload', () => {
    const socket = { handshake: { headers: { cookie: 'token=abc' } }, data: {} };
    const usuario = autenticarUsuarioSocket(socket, { verificarJwt: token => ({ id: token === 'abc' ? 7 : 0 }) });
    assert.equal(usuario.id, 7);
    assert.equal(salaUsuario(7), 'usuario:7');
});

test('token inválido não cria identidade administrativa', () => {
    const socket = { handshake: { headers: { cookie: 'token=invalido' } }, data: {} };
    const usuario = autenticarUsuarioSocket(socket, { verificarJwt: () => { throw new Error('jwt'); } });
    assert.equal(usuario, null);
    assert.equal(socket.data.usuario, undefined);
});
```

- [ ] **Step 2: Rodar RED**

```bash
node --test src/realtime/admin-socket-auth.test.js
```

Expected: FAIL por módulo inexistente.

- [ ] **Step 3: Implementar autenticação administrativa sem quebrar QR público**

`autenticarUsuarioSocket` deve:

```js
const token = lerCookie(socket.handshake.headers.cookie, 'token') || lerBearer(socket.handshake.headers.authorization);
if (!token) return null;
try {
    const payload = verificarJwt(token, secret);
    const id = Number(payload?.id);
    if (!Number.isInteger(id) || id <= 0) return null;
    socket.data.usuario = { id, cargo_id: payload.cargo_id };
    return socket.data.usuario;
} catch {
    return null;
}
```

Não desconectar um socket sem JWT, porque ele ainda pode ser um cliente QR válido que será vinculado por `vincularSessaoPublica`.

- [ ] **Step 4: Alterar `src/socket.js` para sala administrativa controlada pelo servidor**

Na conexão:

```js
const usuario = autenticarUsuarioSocket(socket);
if (usuario) socket.join(salaUsuario(usuario.id));
await vincularSessaoPublica(socket);
```

No evento `entrar_sala`:

```js
if (!socket.data.usuario) return;
if (sala.startsWith('publico:') || sala.startsWith('usuario:')) return;
if (!['cozinha', 'comandas'].includes(sala)) return;
socket.join(sala);
```

Aplicar a mesma proteção a `sair_sala`. Assim cliente público não entra em `cozinha`/`comandas` e cliente admin não escolhe `usuario:{outroId}`.

- [ ] **Step 5: Escrever teste RED de realtime de notificações**

```js
test('nova notificação é emitida somente aos destinatários materializados', async () => {
    const emits = [];
    const realtime = criarNotificacoesRealtime({
        emitir: (sala, evento, payload) => emits.push({ sala, evento, payload })
    });
    await realtime.emitirNova({ id: 1, destinatarios: [4, 8] });
    assert.deepEqual(emits.map(x => x.sala), ['usuario:4', 'usuario:8']);
    assert.ok(emits.every(x => x.evento === 'notificacao_nova'));
});
```

- [ ] **Step 6: Implementar realtime e sincronização de leitura/preferências**

Eventos:

```js
notificacao_nova
notificacao_lida
notificacao_resolvida
notificacoes_preferencias_atualizadas
```

`emitirLeitura` e `emitirPreferencias` enviam apenas para `usuario:{id}`. `emitirResolucao` recebe a lista de destinatários materializados e envia a todos eles. Toda emissão deve absorver exceção/rejeição e registrar `console.warn` sem lançar para a ação de negócio.

- [ ] **Step 7: Integrar leitura e preferências ao realtime**

Depois de persistir `marcarLida`, `marcarTodasLidas` e `salvarPreferencias`, chamar o realtime correspondente. Persistência continua sendo fonte de verdade.

- [ ] **Step 8: Rodar GREEN**

```bash
node --test src/realtime/admin-socket-auth.test.js src/modules/notificacoes/notificacoes.realtime.test.js src/modules/notificacoes/notificacoes.service.test.js
```

Expected: PASS.

- [ ] **Step 9: Commit backend**

```bash
git add src/realtime/admin-socket-auth.js src/realtime/admin-socket-auth.test.js src/socket.js src/modules/notificacoes
git commit -m "feat: protege notificacoes em tempo real por usuario"
```

---

### Task 5: Gatilhos e resolução nos fluxos de negócio

**Files:**
- Modify: `src/modules/notificacoes/notificacoes.repository.js`
- Modify: `src/modules/notificacoes/notificacoes.service.js`
- Modify: `src/modules/notificacoes/notificacoes.service.test.js`
- Modify: `src/modules/pedidos/pedidos.service.js`
- Modify: `src/modules/pedidos/pedidos.service.test.js`
- Modify: `src/modules/itens-comanda/itens-comanda.service.js`
- Modify: `src/modules/comandas/comandas.service.js`

**Interfaces:**
- Produces: `notificacoesService.notificarNovoPedido(resultadoPedido)`.
- Produces: `notificacoesService.avaliarPedidoAposMudanca(pedidoId)`.
- Produces: `notificacoesService.notificarContaSolicitada(comanda)`.
- Produces: `notificacoesService.resolverContaSolicitada(comandaId)`.
- Produces: `executarNotificacaoPosCommit(callback, logger)`.

- [ ] **Step 1: Escrever testes RED das regras de pedido**

Adicionar ao service test:

```js
test('novo pedido resolve quando existe item ativo em Preparando', async () => {
    const calls = [];
    const service = new NotificacoesService({
        connection: {},
        repository: {
            listarStatusAtivosPedido: async () => ['Pendente', 'Preparando'],
            resolverPorChaveLogica: async (_db, chave) => calls.push(['resolver', chave]),
            buscarPorChaveLogica: async () => null
        },
        realtime: { emitirResolucao: async () => {} }
    });
    await service.avaliarPedidoAposMudanca(33);
    assert.deepEqual(calls[0][1], { tipo: 'NOVO_PEDIDO', pedidoId: 33 });
});

test('pedido pronto nasce quando nenhum ativo está Pendente/Preparando', async () => {
    const criadas = [];
    const service = criarServiceComStatus(['Pronto', 'Entregue'], entrada => criadas.push(entrada));
    await service.avaliarPedidoAposMudanca(44);
    assert.equal(criadas[0].tipo, 'PEDIDO_PRONTO');
});

test('pedido pronto resolve quando todos os ativos estão Entregue', async () => {
    const resolvidas = [];
    const service = criarServiceComStatus(['Entregue', 'Entregue'], null, chave => resolvidas.push(chave));
    await service.avaliarPedidoAposMudanca(55);
    assert.ok(resolvidas.some(x => x.tipo === 'PEDIDO_PRONTO' && x.pedidoId === 55));
});

test('zero itens ativos não cria Pedido pronto', async () => {
    const criadas = [];
    const service = criarServiceComStatus([], entrada => criadas.push(entrada));
    await service.avaliarPedidoAposMudanca(66);
    assert.equal(criadas.length, 0);
});
```

O helper do teste deve também devolver `comanda_id`, `mesa_id`, `numero_mesa` e contagem de itens para compor mensagens.

- [ ] **Step 2: Rodar RED**

```bash
node --test src/modules/notificacoes/notificacoes.service.test.js
```

Expected: FAIL por métodos de avaliação ausentes.

- [ ] **Step 3: Implementar queries de estado do pedido**

Repository:

```js
async obterContextoPedido(executor, pedidoId) {
    const pedido = await executor('pedidos as pe')
        .join('comandas as c', 'pe.comanda_id', 'c.id')
        .join('mesas as m', 'c.mesa_id', 'm.id')
        .select('pe.id as pedido_id', 'c.id as comanda_id', 'm.id as mesa_id', 'm.numero as numero_mesa')
        .where('pe.id', pedidoId)
        .first();
    if (!pedido) return null;
    const itens = await executor('itens_comanda')
        .select('status_pedido')
        .where('pedido_id', pedidoId)
        .whereNull('deletado_em');
    return { ...pedido, statusAtivos: itens.map(x => x.status_pedido), quantidadeItens: itens.length };
}
```

- [ ] **Step 4: Implementar avaliação determinística**

```js
async avaliarPedidoAposMudanca(pedidoId) {
    const contexto = await this.repository.obterContextoPedido(this.connection, pedidoId);
    if (!contexto) return;

    const status = contexto.statusAtivos;
    if (status.some(item => ['Preparando', 'Pronto', 'Entregue'].includes(item))) {
        await this.resolverEvento({ tipo: TIPOS_NOTIFICACAO.NOVO_PEDIDO, pedidoId });
    }

    if (status.length > 0 && status.every(item => !['Pendente', 'Preparando'].includes(item))) {
        await this.criarEvento({
            tipo: TIPOS_NOTIFICACAO.PEDIDO_PRONTO,
            pedidoId,
            comandaId: contexto.comanda_id,
            mesaId: contexto.mesa_id,
            titulo: 'Pedido pronto',
            mensagem: `Mesa ${contexto.numero_mesa} · pedido pronto para entrega`,
            dados: { quantidade_itens: contexto.quantidadeItens }
        });
    }

    if (status.length > 0 && status.every(item => item === 'Entregue')) {
        await this.resolverEvento({ tipo: TIPOS_NOTIFICACAO.PEDIDO_PRONTO, pedidoId });
    }
}
```

`resolverEvento` atualiza `resolvida_em` somente se ainda nulo, busca os destinatários materializados e emite `notificacao_resolvida`.

- [ ] **Step 5: Criar wrapper pós-commit que nunca lança para o negócio**

```js
export async function executarNotificacaoPosCommit(callback, logger = console) {
    try {
        await callback();
    } catch (error) {
        try {
            logger?.warn?.('Falha pós-commit na Central de Notificações:', error?.message || error);
        } catch {}
    }
}
```

- [ ] **Step 6: Integrar Novo pedido ao fluxo compartilhado de pedidos**

Em `PedidosService.criarAdmin`, depois de `await trx.commit()` e somente quando `resultado.repetido === false`, chamar:

```js
await executarNotificacaoPosCommit(
    () => notificacoesService.notificarNovoPedido(resultado)
);
```

No fluxo público, inserir a mesma chamada somente depois do commit público já existente. `notificarNovoPedido` usa `resultado.pedido_id`, `resultado.comanda.id`, `resultado.comanda.mesa_id` e `resultado.itens.length`.

Atualizar `pedidos.service.test.js` para provar ordem:

```js
assert.deepEqual(ordem, ['commit', 'notificacao']);
```

E provar que uma rejeição da Central não transforma pedido confirmado em erro.

- [ ] **Step 7: Integrar status e remoção de itens**

Depois do commit de `ItensComandaService.atualizarStatus`, se `itemAtualizado.pedido_id` existir:

```js
await executarNotificacaoPosCommit(
    () => notificacoesService.avaliarPedidoAposMudanca(itemAtualizado.pedido_id)
);
```

Depois do commit de `removerItem`, se o item tiver `pedido_id`, reavaliar também; item removido já estará fora da query por `deletado_em`.

Não criar notificação para itens históricos sem `pedido_id`.

- [ ] **Step 8: Integrar Conta solicitada, Paga e Cancelada**

Depois do commit de `ComandasService.solicitarPagamento`:

```js
await executarNotificacaoPosCommit(
    () => notificacoesService.notificarContaSolicitada({
        id: comandaAtualizada.id,
        mesa_id: comanda.mesa_id
    })
);
```

A mensagem deve usar o número real da mesa; se `solicitarPagamento` ainda não o tiver, consultar o contexto da comanda no repository da Central.

Depois dos commits de `fechar` e `cancelar`:

```js
await executarNotificacaoPosCommit(
    () => notificacoesService.resolverContaSolicitada(comanda.id)
);
```

- [ ] **Step 9: Rodar testes focados**

```bash
node --test src/modules/notificacoes/notificacoes.service.test.js src/modules/pedidos/pedidos.service.test.js
```

Expected: PASS.

- [ ] **Step 10: Rodar regressão backend completa**

```bash
node --test --test-force-exit
```

Expected: PASS, incluindo fluxo público QR.

- [ ] **Step 11: Commit backend**

```bash
git add src/modules/notificacoes src/modules/pedidos/pedidos.service.js src/modules/pedidos/pedidos.service.test.js src/modules/itens-comanda/itens-comanda.service.js src/modules/comandas/comandas.service.js
git commit -m "feat: conecta eventos operacionais as notificacoes"
```

---

### Task 6: Regras puras e cliente HTTP no frontend

**Files:**
- Create: `comandas-lanchonete-frontend/src/lib/notifications.mjs`
- Create: `comandas-lanchonete-frontend/src/lib/notifications.test.mjs`
- Create: `comandas-lanchonete-frontend/src/lib/notification-sound.mjs`
- Create: `comandas-lanchonete-frontend/src/lib/notification-sound.test.mjs`
- Create: `comandas-lanchonete-frontend/src/services/notificacoes.service.js`

**Interfaces:**
- Produces: `contarBadge(notificacoes)`.
- Produces: `selecionarRecentes(notificacoes, limite = 10)`.
- Produces: `filtrarNotificacoes(notificacoes, filtros)`.
- Produces: `destinoNotificacao(notificacao, hasPermission)`.
- Produces: `deveMostrarToast({ notificacao, preferencias, pathname })`.
- Produces: `deveTocarSom(preferencias)`.
- Produces: `criarControleCooldownSom({ intervaloMs = 3000 })`.
- Produces: `notificacoesService` HTTP.

- [ ] **Step 1: Escrever testes RED das regras de UI**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    contarBadge,
    selecionarRecentes,
    filtrarNotificacoes,
    destinoNotificacao,
    deveMostrarToast,
    deveTocarSom
} from './notifications.mjs';

const base = { preferencias: { notificacoes_ativas: true, mostrar_badge: true, mostrar_toast: true, tocar_som: true } };

test('badge conta somente não lidas e não resolvidas', () => {
    const itens = [
        { id: 1, lida_em: null, resolvida_em: null },
        { id: 2, lida_em: 'x', resolvida_em: null },
        { id: 3, lida_em: null, resolvida_em: 'x' }
    ];
    assert.equal(contarBadge(itens), 1);
});

test('dropdown mantém somente 10 mais recentes', () => {
    const itens = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, criado_em: new Date(2026, 8, 1, 0, i).toISOString() }));
    assert.equal(selecionarRecentes(itens).length, 10);
    assert.equal(selecionarRecentes(itens)[0].id, 12);
});

test('filtros de estado e tipo são combináveis', () => {
    const itens = [
        { id: 1, tipo: 'NOVO_PEDIDO', lida_em: null, resolvida_em: null },
        { id: 2, tipo: 'PEDIDO_PRONTO', lida_em: null, resolvida_em: 'x' }
    ];
    assert.deepEqual(filtrarNotificacoes(itens, { estado: 'pendentes', tipo: 'NOVO_PEDIDO' }).map(x => x.id), [1]);
});

test('conta solicitada prioriza comanda quando pode fechar', () => {
    const n = { tipo: 'CONTA_SOLICITADA', comanda_id: 77 };
    assert.equal(destinoNotificacao(n, p => p === 'comandas.fechar'), '/admin/comandas/77');
    assert.equal(destinoNotificacao(n, p => p === 'caixas.visualizar'), '/admin/caixa');
});

test('toast é suprimido na tela diretamente relacionada mas som continua permitido', () => {
    const n = { tipo: 'PEDIDO_PRONTO', comanda_id: 77 };
    assert.equal(deveMostrarToast({ notificacao: n, preferencias: base.preferencias, pathname: '/admin/comandas/77' }), false);
    assert.equal(deveTocarSom(base.preferencias), true);
});
```

- [ ] **Step 2: Rodar RED**

```bash
cd comandas-lanchonete-frontend
node --test src/lib/notifications.test.mjs
```

Expected: FAIL por módulo inexistente.

- [ ] **Step 3: Implementar regras puras**

Regras de destino:

```js
NOVO_PEDIDO -> '/admin/cozinha'
PEDIDO_PRONTO -> `/admin/comandas/${comanda_id}`
CONTA_SOLICITADA + comandas.fechar -> `/admin/comandas/${comanda_id}`
CONTA_SOLICITADA somente caixas.visualizar -> '/admin/caixa'
```

`deveMostrarToast` retorna false quando `!notificacoes_ativas`, `!mostrar_toast` ou `pathname === destino`. `deveTocarSom` depende apenas de `notificacoes_ativas && tocar_som`.

- [ ] **Step 4: Escrever teste RED do cooldown de som**

```js
import { criarControleCooldownSom } from './notification-sound.mjs';

test('cooldown bloqueia sons por 3 segundos e libera depois', () => {
    let agora = 1000;
    const controle = criarControleCooldownSom({ intervaloMs: 3000, agora: () => agora });
    assert.equal(controle.tentar(), true);
    agora = 3999;
    assert.equal(controle.tentar(), false);
    agora = 4000;
    assert.equal(controle.tentar(), true);
});
```

- [ ] **Step 5: Implementar cooldown e som curto sem asset binário**

`notification-sound.mjs` exporta o controle puro e um helper browser:

```js
export function tocarSomNotificacao() {
    if (typeof window === 'undefined') return;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.value = 0.04;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
    osc.addEventListener?.('ended', () => ctx.close());
}
```

O provider chamará esse helper somente após `controle.tentar()` retornar true.

- [ ] **Step 6: Criar `notificacoes.service.js`**

Usar `@/lib/api.js` e expor:

```js
listar(params)
resumo()
marcarLida(id)
marcarTodasLidas()
obterPreferencias()
salvarPreferencias(preferencias)
```

Rotas exatamente iguais ao contrato do backend.

- [ ] **Step 7: Rodar GREEN**

```bash
npm test
```

Expected: PASS incluindo os novos testes `notifications*.test.mjs`.

- [ ] **Step 8: Commit frontend**

```bash
git add comandas-lanchonete-frontend/src/lib/notifications.mjs comandas-lanchonete-frontend/src/lib/notifications.test.mjs comandas-lanchonete-frontend/src/lib/notification-sound.mjs comandas-lanchonete-frontend/src/lib/notification-sound.test.mjs comandas-lanchonete-frontend/src/services/notificacoes.service.js
git commit -m "feat: adiciona regras de notificacoes no frontend"
```

---

### Task 7: Provider global, reconexão e sincronização multi-dispositivo

**Files:**
- Create: `comandas-lanchonete-frontend/src/contexts/NotificationsContext.jsx`
- Create: `comandas-lanchonete-frontend/src/hooks/useNotifications.js`
- Modify: `comandas-lanchonete-frontend/src/components/layouts/adminLayoutClient/AdminLayoutClient.jsx`
- Modify: `comandas-lanchonete-frontend/src/lib/notifications.mjs`
- Modify: `comandas-lanchonete-frontend/src/lib/notifications.test.mjs`

**Interfaces:**
- Produces context: `{ notificacoes, resumo, preferencias, loading, marcarLida, marcarTodasLidas, salvarPreferencias, recarregar }`.
- Consumes: `conectarSocket()` de `src/lib/socket.js`.

- [ ] **Step 1: Adicionar teste RED do redutor puro de eventos**

Adicionar a `notifications.mjs` a interface `aplicarEventoNotificacao(estado, evento)` e escrever:

```js
test('nova notificação entra no topo sem duplicar id', () => {
    const estado = [{ id: 1, titulo: 'A' }];
    const nova = { id: 2, titulo: 'B' };
    assert.deepEqual(aplicarEventoNotificacao(estado, { tipo: 'nova', notificacao: nova }).map(x => x.id), [2, 1]);
    assert.deepEqual(aplicarEventoNotificacao([nova, ...estado], { tipo: 'nova', notificacao: nova }).map(x => x.id), [2, 1]);
});

test('evento de leitura e resolução atualiza item existente', () => {
    const estado = [{ id: 4, lida_em: null, resolvida_em: null }];
    const lido = aplicarEventoNotificacao(estado, { tipo: 'lida', id: 4, lida_em: 'L' });
    const resolvido = aplicarEventoNotificacao(lido, { tipo: 'resolvida', id: 4, resolvida_em: 'R' });
    assert.equal(resolvido[0].lida_em, 'L');
    assert.equal(resolvido[0].resolvida_em, 'R');
});
```

- [ ] **Step 2: Rodar RED e implementar o redutor**

```bash
node --test src/lib/notifications.test.mjs
```

Expected: FAIL, depois PASS após implementar `aplicarEventoNotificacao` sem mutar o array recebido.

- [ ] **Step 3: Implementar `NotificationsContext` com bootstrap por API**

Ao montar para usuário autenticado:

```js
const [lista, resumo, preferencias] = await Promise.all([
    notificacoesService.listar({ pagina: 1, limite: 50 }),
    notificacoesService.resumo(),
    notificacoesService.obterPreferencias()
]);
```

Esse bootstrap atualiza estado mas **não** chama toast nem som.

- [ ] **Step 4: Ligar Socket.IO somente depois do bootstrap**

Fluxo:

```js
let ativo = true;
let prontoParaAlertar = false;
await carregarFonteDeVerdade();
if (!ativo) return;
prontoParaAlertar = true;
const socket = conectarSocket();
```

Registrar handlers para `notificacao_nova`, `notificacao_lida`, `notificacao_resolvida`, `notificacoes_preferencias_atualizadas` e `connect`.

No primeiro `connect`, não reproduzir backlog. Em reconexões posteriores, chamar `carregarFonteDeVerdade()`; eventos recebidos diretamente em `notificacao_nova` após `prontoParaAlertar = true` podem gerar toast/som.

- [ ] **Step 5: Implementar alerta runtime**

Para `notificacao_nova`:

```js
setNotificacoes(anterior => aplicarEventoNotificacao(anterior, { tipo: 'nova', notificacao }));
if (deveMostrarToast({ notificacao, preferencias, pathname })) {
    toast(notificacao.mensagem, { icon: '🔔' });
}
if (deveTocarSom(preferencias) && cooldownSom.current.tentar()) {
    tocarSomNotificacao();
}
```

Não usar `localStorage` para preferência de som.

- [ ] **Step 6: Implementar ações otimistas com reconciliação**

`marcarLida(id)` atualiza imediatamente `lida_em`, chama API e, se falhar, executa `recarregar()`.

`marcarTodasLidas()` marca localmente todas como lidas, chama API e reconcilia em erro.

`salvarPreferencias(novas)` atualiza localmente, chama API e usa a resposta persistida; outras abas/dispositivos recebem `notificacoes_preferencias_atualizadas`.

- [ ] **Step 7: Montar provider no layout administrativo**

Em `AdminLayoutClient.jsx`, envolver somente o painel autenticado:

```jsx
<NotificationsProvider>
    <div className={styles.layoutContainer}>...</div>
</NotificationsProvider>
```

A Central não deve ser montada em rotas públicas.

- [ ] **Step 8: Rodar testes e lint focado**

```bash
npm test
npx eslint src/contexts/NotificationsContext.jsx src/hooks/useNotifications.js src/lib/notifications.mjs
```

Expected: PASS.

- [ ] **Step 9: Commit frontend**

```bash
git add comandas-lanchonete-frontend/src/contexts/NotificationsContext.jsx comandas-lanchonete-frontend/src/hooks/useNotifications.js comandas-lanchonete-frontend/src/components/layouts/adminLayoutClient/AdminLayoutClient.jsx comandas-lanchonete-frontend/src/lib/notifications.mjs comandas-lanchonete-frontend/src/lib/notifications.test.mjs
git commit -m "feat: sincroniza notificacoes no painel"
```

---

### Task 8: Sino, badge e dropdown no Header

**Files:**
- Create: `comandas-lanchonete-frontend/src/components/notifications/NotificationBell.jsx`
- Create: `comandas-lanchonete-frontend/src/components/notifications/NotificationBell.module.css`
- Modify: `comandas-lanchonete-frontend/src/components/header/Header.jsx`
- Modify: `comandas-lanchonete-frontend/src/components/header/Header.module.css`
- Modify: `comandas-lanchonete-frontend/src/lib/notifications.test.mjs`

**Interfaces:**
- Consumes: `useNotifications()`.
- Consumes: `destinoNotificacao()` e `selecionarRecentes()`.

- [ ] **Step 1: Adicionar teste puro para visibilidade do badge**

Exportar `valorBadge({ notificacoes, preferencias })` de `notifications.mjs`:

```js
test('badge desaparece quando preferência está desligada', () => {
    const notificacoes = [{ id: 1, lida_em: null, resolvida_em: null }];
    assert.equal(valorBadge({ notificacoes, preferencias: { notificacoes_ativas: true, mostrar_badge: false } }), null);
    assert.equal(valorBadge({ notificacoes, preferencias: { notificacoes_ativas: true, mostrar_badge: true } }), 1);
});
```

`notificacoes_ativas = false` também retorna `null` para o badge, conforme chave geral de alertas aprovada.

- [ ] **Step 2: Rodar RED/GREEN da regra de badge**

```bash
node --test src/lib/notifications.test.mjs
```

Expected: PASS depois da função mínima.

- [ ] **Step 3: Implementar `NotificationBell.jsx`**

Comportamento obrigatório:

```jsx
<button aria-label="Notificações" onClick={() => setAberto(v => !v)}>
    <Bell size={20} />
    {badge > 0 && <span>{badge > 99 ? '99+' : badge}</span>}
</button>
```

Dropdown:

- usa `selecionarRecentes(notificacoes, 10)`;
- mistura lidas/não lidas;
- não lidas recebem classe `unread`;
- resolvidas recebem classe `resolved`;
- botão “Marcar todas como lidas” chama `marcarTodasLidas()`;
- “Ver todas” navega para `/admin/notificacoes`;
- clique em item chama `await marcarLida(id)` e depois `router.push(destinoNotificacao(...))`.

Usar `hasPermission` do `useAuth()` para destino de Conta solicitada.

- [ ] **Step 4: Inserir sino no Header**

Em `Header.jsx`, colocar `<NotificationBell />` no grupo `headerActions`, próximo ao alternador de tema e antes das informações de usuário.

- [ ] **Step 5: CSS responsivo**

O dropdown deve ficar ancorado à direita do sino, ter largura máxima compatível com mobile e `z-index` acima do conteúdo. Não alterar comportamento do menu lateral.

- [ ] **Step 6: Rodar lint e build parcial**

```bash
npx eslint src/components/notifications/NotificationBell.jsx src/components/header/Header.jsx
npm test
```

Expected: PASS.

- [ ] **Step 7: Commit frontend**

```bash
git add comandas-lanchonete-frontend/src/components/notifications comandas-lanchonete-frontend/src/components/header comandas-lanchonete-frontend/src/lib/notifications.mjs comandas-lanchonete-frontend/src/lib/notifications.test.mjs
git commit -m "feat: adiciona sino e dropdown de notificacoes"
```

---

### Task 9: Página da Central e preferências do usuário

**Files:**
- Create: `comandas-lanchonete-frontend/src/app/admin/notificacoes/page.jsx`
- Create: `comandas-lanchonete-frontend/src/app/admin/notificacoes/page.module.css`
- Modify: `comandas-lanchonete-frontend/src/lib/notifications.mjs`
- Modify: `comandas-lanchonete-frontend/src/lib/notifications.test.mjs`

**Interfaces:**
- Consumes: `useNotifications()`.
- Consumes: `filtrarNotificacoes()` e `destinoNotificacao()`.

- [ ] **Step 1: Garantir teste dos filtros completos**

Adicionar casos para cada estado e cada tipo:

```js
for (const estado of ['todas', 'nao_lidas', 'pendentes', 'resolvidas']) {
    test(`filtro ${estado} retorna conjunto coerente`, () => {
        const resultado = filtrarNotificacoes(FIXTURES, { estado, tipo: null });
        assert.ok(Array.isArray(resultado));
    });
}

for (const tipo of ['NOVO_PEDIDO', 'PEDIDO_PRONTO', 'CONTA_SOLICITADA']) {
    test(`filtro tipo ${tipo} não deixa outro tipo passar`, () => {
        assert.ok(filtrarNotificacoes(FIXTURES, { estado: 'todas', tipo }).every(n => n.tipo === tipo));
    });
}
```

- [ ] **Step 2: Implementar página `/admin/notificacoes`**

Estados locais:

```js
const [estado, setEstado] = useState('todas');
const [tipo, setTipo] = useState(null);
```

Controles visíveis:

- Todas
- Não lidas
- Pendentes
- Resolvidas
- Novo pedido
- Pedido pronto
- Conta solicitada

Renderizar data/hora, título, mensagem e marcador visual de lida/resolvida. Clique usa a mesma navegação do sino.

- [ ] **Step 3: Implementar bloco de preferências**

Quatro toggles controlados:

```jsx
notificacoes_ativas
mostrar_badge
mostrar_toast
tocar_som
```

Cada alteração chama:

```js
await salvarPreferencias({
    ...preferencias,
    [campo]: !preferencias[campo]
});
```

Quando `notificacoes_ativas` estiver false, manter os três toggles específicos visíveis e editáveis; eles entram em vigor quando a chave geral voltar a true.

- [ ] **Step 4: Garantir estados de carregamento e vazio**

Mensagens exatas:

```text
Carregando notificações...
Nenhuma notificação encontrada para estes filtros.
```

Falha de atualização de preferência deve disparar toast de erro e recarregar o estado persistido pelo provider.

- [ ] **Step 5: Rodar testes, lint e build**

```bash
npm test
npm run lint
npm run build
```

Expected: PASS. O warning conhecido de workspace root por múltiplos lockfiles não conta como falha se o build finalizar com sucesso.

- [ ] **Step 6: Commit frontend**

```bash
git add comandas-lanchonete-frontend/src/app/admin/notificacoes comandas-lanchonete-frontend/src/lib/notifications.mjs comandas-lanchonete-frontend/src/lib/notifications.test.mjs
git commit -m "feat: adiciona central e preferencias de notificacoes"
```

---

### Task 10: Verificação integrada e checklist de segurança

**Files:**
- Verify only; não alterar código sem primeiro reproduzir qualquer falha com teste.

**Interfaces:**
- Consumes todos os contratos das Tasks 1–9.
- Produces evidência final de testes/build e checklist manual do MVP.

- [ ] **Step 1: Rodar backend completo**

No backend:

```bash
node --test --test-force-exit
node --check src/database/migrations/20260909010000_020_criar_central_notificacoes.js
```

Expected: `fail 0` e `node --check` sem erro.

- [ ] **Step 2: Rodar frontend completo**

No diretório `comandas-lanchonete-frontend/comandas-lanchonete-frontend`:

```bash
npm test
npm run lint
npm run build
```

Expected: todos passam.

- [ ] **Step 3: Validar manualmente segurança de salas**

Com dois usuários administrativos distintos e uma sessão pública QR:

```text
1. Usuário A conecta e recebe eventos apenas de usuario:A.
2. Usuário B conecta e recebe eventos apenas de usuario:B.
3. Cliente tenta emitir entrar_sala("usuario:<outro>") e não recebe eventos dessa sala.
4. Cliente QR tenta entrar em "cozinha" ou "comandas" e não é admitido.
5. QR público continua recebendo apenas os eventos publico:* já existentes.
```

- [ ] **Step 4: Validar manualmente os três gatilhos**

```text
Novo pedido: criar um pedido com múltiplos itens -> 1 notificação para cozinha; mover um item Pendente→Preparando -> notificação resolve.
Pedido pronto: deixar todos os itens ativos em Pronto/Entregue -> 1 notificação; entregar todos -> resolve.
Conta solicitada: solicitar pagamento -> 1 notificação; pagar ou cancelar -> resolve.
```

Repetir o mesmo pedido/solicitação não pode criar duplicata lógica.

- [ ] **Step 5: Validar preferências em dois dispositivos**

```text
1. Login do mesmo usuário em dois navegadores/dispositivos.
2. Desligar som em A -> B recebe a preferência atualizada.
3. Desligar toast mantendo badge -> evento novo aumenta badge sem toast/som.
4. Desligar notificacoes_ativas -> histórico continua crescendo, mas badge/toast/som ficam silenciosos.
5. Reativar -> canais voltam a respeitar os toggles específicos persistidos.
```

- [ ] **Step 6: Validar backlog e navegação**

```text
1. Criar notificações, sair e entrar novamente -> histórico/badge aparecem sem toast/som antigos.
2. Abrir a comanda relacionada e receber Pedido pronto -> sem toast, som ainda permitido.
3. Clicar Novo pedido -> Cozinha.
4. Clicar Pedido pronto -> comanda específica.
5. Conta solicitada com comandas.fechar -> comanda; somente caixas.visualizar -> caixa.
```

- [ ] **Step 7: Conferir working trees e branch alvo**

Nos dois repositórios:

```bash
git branch --show-current
git status --short
```

Expected: `feature/mvp-public-qr-flow` e working tree limpa antes do handoff ao usuário.

- [ ] **Step 8: Não marcar como concluído sem teste do usuário**

Após enviar o código, manter o card correspondente em **💻 EM DESENVOLVIMENTO**. Somente mover para concluído depois que o usuário testar o fluxo real e autorizar explicitamente.
