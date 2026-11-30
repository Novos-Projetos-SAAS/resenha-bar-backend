# Pedido em lote do garçom — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Permitir que o garçom monte um rascunho persistente com vários itens e confirme um único pedido administrativo atômico, idempotente e integrado ao tempo real existente.

**Architecture:** O backend ganha um núcleo de Pedido reutilizável pelas bordas pública e administrativa; as bordas continuam responsáveis por autenticar o ator e o núcleo valida, grava e totaliza o lote dentro da transação. No frontend, toda a regra do rascunho e do envio fica em módulos puros testáveis, enquanto o modal existente passa a apenas apresentar e acionar esse estado.

**Tech Stack:** Node.js ESM, Express 5, Knex/PostgreSQL, Socket.IO, `node:test`; Next.js 16, React 19, Axios, CSS Modules.

**Spec:** `docs/superpowers/specs/2026-09-07-pedido-em-lote-garcom-design.md`

## Global Constraints

- Não implementar Central de Notificações, Web Push, rascunho compartilhado, nova tela de carrinho nem alterações de pagamento/caixa.
- `POST /api/pedidos/admin` usa autenticação administrativa, `itens_comanda.adicionar` e a mesma proteção de loja aberta já usada para adicionar consumo.
- O servidor deriva `usuario_id` de `req.usuario.id`; ignora `usuario_id`, `preco` e `origem` enviados pelo cliente.
- Um envio cria exatamente um registro em `pedidos` e N registros em `itens_comanda`, todos com o mesmo `pedido_id`, dentro de uma transação.
- A comanda é bloqueada com `FOR UPDATE` e precisa continuar `Aberta`; qualquer item inválido aborta o lote inteiro.
- Produto e categoria precisam existir, estar ativos e não excluídos; o preço atual do banco precisa ser finito e maior que zero.
- Quantidade é inteira de 1 a 50; o lote tem de 1 a 50 linhas; observação recebe `trim`, vazio vira `null` e o limite é 255 caracteres.
- Novos pedidos públicos e administrativos gravam `request_hash`; uma chave com o mesmo hash reutiliza o pedido e uma chave com hash diferente responde `409`. Registros públicos antigos com `request_hash = null` continuam sendo tratados como replay compatível.
- Eventos de cozinha/comanda/público acontecem somente depois de `commit`; falha de Socket.IO nunca reverte o pedido.
- O frontend consolida apenas `produto_id + observação normalizada` exatamente iguais; não faz comparação case-insensitive.
- O rascunho usa `lanchonete:pedido-rascunho:<usuarioId>:<comandaId>`, sobrevive a fechar modal/rota/F5 e nunca atravessa usuários ou comandas.
- Retry sem alterar o rascunho reutiliza a mesma chave. Qualquer adição, edição ou remoção muda o conteúdo e invalida a chave anterior, para que a próxima tentativa gere uma nova chave coerente com o `request_hash`.
- Erro ou timeout preserva itens e chave; apenas sucesso confirmado ou comanda diferente de `Aberta` limpa o rascunho.
- Não reescrever migrations históricas e não quebrar os contratos externos do fluxo público.
- Todo código comportamental novo segue RED → GREEN → REFACTOR, com a falha esperada e o resultado verde registrados no relatório da tarefa.

---

### Task 1: Adaptar o schema de `pedidos` aos dois atores

**Repository:** backend

**Files:**
- Create: `src/database/migrations/20260907100000_019_adaptar_pedidos_para_fluxo_admin.js`
- Create: `src/modules/pedidos/pedidos.migration.test.js`

**Interfaces:**
- Consumes: tabela `pedidos` criada pela migration `20260903130000_018_criar_fluxo_publico_qr.js`.
- Produces: `pedidos.usuario_id` nullable/FK, `pedidos.request_hash` nullable, participantes públicos opcionais e unicidade parcial `uq_pedidos_usuario_idempotencia`.

- [ ] **Step 1: Escrever o teste falhando da migration**

Importar `up` e `down` em `pedidos.migration.test.js`. Usar um fake de Knex que execute os callbacks de `schema.alterTable`, registre `integer`, `string`, `foreign`, `index`, `dropForeign`, `dropColumn` e capture cada SQL passado a `raw`. Verificar literalmente:

```js
assert.deepEqual(colunasAdicionadas, [
  ['usuario_id', 'integer', true],
  ['request_hash', 'string', 64, true]
]);
assert.match(sqlUp, /ALTER COLUMN participante_id DROP NOT NULL/);
assert.match(sqlUp, /ALTER COLUMN sessao_publica_id DROP NOT NULL/);
assert.match(sqlUp, /CREATE UNIQUE INDEX IF NOT EXISTS uq_pedidos_usuario_idempotencia/);
assert.match(sqlUp, /WHERE usuario_id IS NOT NULL/);
assert.match(sqlDown, /DROP INDEX IF EXISTS uq_pedidos_usuario_idempotencia/);
```

- [ ] **Step 2: Confirmar RED**

Run: `node --test src/modules/pedidos/pedidos.migration.test.js`

Expected: FAIL porque a migration ainda não existe.

- [ ] **Step 3: Implementar a migration mínima**

`up` deve adicionar a FK com `ON DELETE SET NULL`/`ON UPDATE CASCADE`, o índice simples `idx_pedidos_usuario_criado`, tornar `participante_id` e `sessao_publica_id` nullable e criar:

```sql
CREATE UNIQUE INDEX IF NOT EXISTS uq_pedidos_usuario_idempotencia
ON pedidos (usuario_id, idempotency_key)
WHERE usuario_id IS NOT NULL;
```

`down` remove primeiro o índice parcial e o índice simples, depois FK/colunas e, por último, restaura `NOT NULL` nas colunas públicas. Preservar apenas `criado_em`: pedidos são imutáveis e esse é o padrão atual da tabela.

- [ ] **Step 4: Confirmar GREEN e regressão**

Run: `node --test src/modules/pedidos/pedidos.migration.test.js`

Expected: PASS, sem warnings.

Run: `node --test --test-force-exit`

Expected: todos os testes existentes passam.

- [ ] **Step 5: Commit**

```bash
git add src/database/migrations/20260907100000_019_adaptar_pedidos_para_fluxo_admin.js src/modules/pedidos/pedidos.migration.test.js
git commit -m "feat(db): suporta pedidos administrativos em lote"
```

---

### Task 2: Extrair o núcleo transacional compartilhado de Pedido

**Repository:** backend

**Files:**
- Create: `src/modules/pedidos/pedidos.utils.js`
- Create: `src/modules/pedidos/pedidos.repository.js`
- Create: `src/modules/pedidos/pedidos.service.js`
- Create: `src/modules/pedidos/pedidos.utils.test.js`
- Create: `src/modules/pedidos/pedidos.service.test.js`
- Modify: `src/modules/publico/publico.utils.js`
- Modify: `src/modules/publico/publico.service.js`
- Modify: `src/modules/publico/publico.utils.test.js`

**Interfaces:**
- Consumes: schema da Task 1; contexto público já bloqueado/criado por `PublicoService.finalizarPedido`.
- Produces: `normalizarItensPedido`, `validarIdempotencyKey`, `calcularRequestHash`, `PedidosRepository` e `PedidosService.persistirNoContexto(executor, entrada)`.

- [ ] **Step 1: Escrever RED para normalização e hash**

Cobrir valores válidos, lote vazio/maior que 50, quantidade fora de 1–50, observação maior que 255 e hash determinístico. Cada erro de linha precisa expor `error.detalhes` com `{ indice, produto_id, mensagem }`.

```js
const itens = normalizarItensPedido([
  { produto_id: '10', quantidade: '2', observacao: '  Sem cebola  ' }
]);
assert.deepEqual(itens, [{ produto_id: 10, quantidade: 2, observacao: 'Sem cebola' }]);
assert.equal(
  calcularRequestHash({ comanda_id: 7, itens }),
  calcularRequestHash({ comanda_id: '7', itens: [{ ...itens[0] }] })
);
```

Run: `node --test src/modules/pedidos/pedidos.utils.test.js`

Expected: FAIL por módulo inexistente.

- [ ] **Step 2: Implementar utilitários mínimos e manter compatibilidade pública**

Usar SHA-256 sobre `JSON.stringify({ comanda_id: Number(comanda_id), itens: normalizarItensPedido(itens) })`. `publico.utils.js` deve importar e reexportar `normalizarItensPedido` como `validarItensPedido` e reexportar `validarIdempotencyKey`, mantendo todos os imports existentes.

Run: `node --test src/modules/pedidos/pedidos.utils.test.js src/modules/publico/publico.utils.test.js`

Expected: PASS.

- [ ] **Step 3: Escrever RED do serviço com repositório fake**

Instanciar `new PedidosService({ repository: fakeRepository })`. O fake registra chamadas e oferece:

```js
{
  buscarReplay(executor, escopo, chave),
  bloquearComanda(executor, comandaId),
  listarProdutosDisponiveis(executor, produtoIds),
  inserirPedido(executor, dados),
  inserirItens(executor, itens),
  calcularTotalPedido(executor, pedidoId),
  recalcularTotalComanda(executor, comandaId),
  registrarLog(executor, dados)
}
```

Cobrir: todos os itens usam um único `pedido_id`; ator público grava `sessao_publica_id`/`participante_id` e origem `Cliente`; ator admin grava `usuario_id` e origem `Garçom`; preço vem do repositório; produto ausente invalida todo o lote antes de qualquer insert; comanda não `Aberta` falha antes dos inserts; replays de hash igual não escrevem; hash diferente retorna erro `409`; chave pública legada com hash nulo continua replay.

Run: `node --test src/modules/pedidos/pedidos.service.test.js`

Expected: FAIL porque serviço/repositório ainda não existem.

- [ ] **Step 4: Implementar repository e serviço**

`PedidosRepository` concentra somente consultas Knex. `PedidosService.persistirNoContexto(executor, entrada)` recebe:

```js
{
  ator: { tipo: 'publico', sessao_publica_id, participante_id, nome }
      // ou { tipo: 'admin', usuario_id, nome }
  comanda_id,
  itens,
  idempotency_key,
  contextoReq
}
```

O método normaliza, calcula hash, procura replay no escopo correto, bloqueia a comanda, valida produtos/categoria/preço, cria pedido, cria itens, recalcula total e registra log. Ele **não** inicia/commita/rollbacka transação nem emite Socket.IO; retorna:

```js
{
  pedido_id,
  repetido,
  itens,
  total_pedido,
  valor_total_comanda,
  comanda,
  ator
}
```

- [ ] **Step 5: Fazer o fluxo público delegar sem mudar seu contrato**

Dentro da transação já existente em `PublicoService.finalizarPedido`, manter validação de sessão/mesa, criação opcional de comanda/participante e verificação de loja. Substituir a busca idempotente, busca de produtos, inserts e totalização duplicados por `pedidosService.persistirNoContexto(trx, { ator: { tipo: 'publico', sessao_publica_id: sessao.id, participante_id: participante.id, nome: participante.nome }, comanda_id: comanda.id, itens: itensNormalizados, idempotency_key: chaveIdempotencia, contextoReq })`. Gravar `request_hash` em novos pedidos públicos. Continuar retornando `{ pedido, repetido }` e usando status HTTP atual.

- [ ] **Step 6: Confirmar GREEN e regressão pública**

Run: `node --test src/modules/pedidos/pedidos.utils.test.js src/modules/pedidos/pedidos.service.test.js src/modules/publico/publico.utils.test.js`

Expected: PASS, sem warnings.

Run: `node --test --test-force-exit`

Expected: suíte completa passa.

- [ ] **Step 7: Commit**

```bash
git add src/modules/pedidos src/modules/publico/publico.utils.js src/modules/publico/publico.service.js src/modules/publico/publico.utils.test.js
git commit -m "refactor(pedidos): centraliza criação transacional"
```

---

### Task 3: Expor o endpoint administrativo idempotente

**Repository:** backend

**Files:**
- Create: `src/modules/pedidos/pedidos.controller.js`
- Create: `src/modules/pedidos/pedidos.routes.js`
- Create: `src/modules/pedidos/pedidos.controller.test.js`
- Modify: `src/modules/pedidos/pedidos.service.js`
- Modify: `src/middlewares/errorHandler.js`
- Modify: `src/routes/index.js`

**Interfaces:**
- Consumes: `PedidosService.persistirNoContexto` da Task 2.
- Produces: `PedidosService.criarAdmin`, controller injetável e `POST /api/pedidos/admin`.

- [ ] **Step 1: Escrever RED do wrapper administrativo**

Com connection/transação e serviço core fakes, testar que `criarAdmin` começa uma transação, passa exclusivamente `usuario_id` autenticado, confirma uma criação, confirma um replay e executa rollback em falha. Dois envios com chaves diferentes chegam ao core como pedidos independentes.

Run: `node --test src/modules/pedidos/pedidos.service.test.js`

Expected: FAIL porque `criarAdmin` não existe.

- [ ] **Step 2: Implementar `criarAdmin`**

Assinatura:

```js
async criarAdmin(usuarioId, { comanda_id, idempotency_key, itens }, contextoReq = {})
```

Validar `usuarioId` e delegar ao core com `{ tipo: 'admin', usuario_id: Number(usuarioId) }`. O wrapper é dono de `connection.transaction()`, `commit` e `rollback`. Dados de ator/preço/origem extras do body nunca são encaminhados.

- [ ] **Step 3: Escrever RED do controller**

Usar `criarPedidosController(serviceFake)` e stubs de `req`, `res.status().json()` e `next`. Verificar `201` para `{ repetido:false }`, `200` para `{ repetido:true }`, corpo contendo `pedido_id`, `repetido`, `itens`, `total_pedido`, `valor_total_comanda`, e `next(error)` em falha. Verificar que o ID usado é `req.usuario.id`, mesmo quando o body contém outro `usuario_id`.

Run: `node --test src/modules/pedidos/pedidos.controller.test.js`

Expected: FAIL por controller inexistente.

- [ ] **Step 4: Implementar controller, detalhes de erro e rota**

Exportar fábrica e instância padrão:

```js
export function criarPedidosController(service = pedidosService) {
  return {
    async criarAdmin(req, res, next) {
      try {
        const resultado = await service.criarAdmin(
          req.usuario.id,
          req.body || {},
          req.contexto || {}
        );
        return res.status(resultado.repetido ? 200 : 201).json({
          status: 'success',
          data: resultado
        });
      } catch (error) {
        return next(error);
      }
    }
  };
}
export default criarPedidosController();
```

Quando `error.detalhes` existir, `errorHandler` inclui `details: error.detalhes` no JSON de falha. A rota precisa ter, nesta ordem:

```js
rotasPedidos.use(verificarToken);
rotasPedidos.post(
  '/admin',
  checkPermission('itens_comanda.adicionar'),
  verificarEstabelecimentoAberto,
  pedidosController.criarAdmin
);
```

Registrar `routes.use('/pedidos', rotasPedidos)` em `src/routes/index.js`.

- [ ] **Step 5: Confirmar GREEN e regressão**

Run: `node --test src/modules/pedidos/pedidos.controller.test.js src/modules/pedidos/pedidos.service.test.js`

Expected: PASS.

Run: `node --test --test-force-exit`

Expected: suíte completa passa.

- [ ] **Step 6: Commit**

```bash
git add src/modules/pedidos src/middlewares/errorHandler.js src/routes/index.js
git commit -m "feat(api): adiciona pedido administrativo em lote"
```

---

### Task 4: Unificar leitura e eventos pós-commit

**Repository:** backend

**Files:**
- Create: `src/modules/pedidos/pedidos.realtime.js`
- Create: `src/modules/pedidos/pedidos.realtime.test.js`
- Modify: `src/modules/pedidos/pedidos.repository.js`
- Modify: `src/modules/pedidos/pedidos.service.js`
- Modify: `src/modules/publico/publico.service.js`
- Modify: `src/modules/itens-comanda/itens-comanda.service.js`

**Interfaces:**
- Consumes: resultado confirmado das Tasks 2–3.
- Produces: `emitirPedidoConfirmado(resultado, emitir)` e leitura de pedido/fila compatível com participante público ou usuário administrativo.

- [ ] **Step 1: Escrever RED da leitura dos dois atores**

Testar o repository com executor fake verificando `leftJoin` para `comanda_participantes` e `usuarios`, além de seleção equivalente a:

```sql
COALESCE(cp.nome, u.nome, c.cliente_nome, 'Atendimento') AS solicitante_nome
```

Testar `PedidosService.buscarPedidoPorId` formatando itens, status e total para um pedido administrativo sem participante.

Run: `node --test src/modules/pedidos/pedidos.service.test.js`

Expected: FAIL até a leitura comum existir.

- [ ] **Step 2: Implementar leitura comum e adaptar consumidores**

Mover a consulta/formatação de `PublicoService.buscarPedidoPorId` para o módulo `pedidos`; deixar o método público como delegação compatível. Em `listarFilaCozinha`, adicionar `leftJoin('usuarios as u', 'pe.usuario_id', 'u.id')` e o `COALESCE` acima. Preservar `pedido_id` no retorno da fila.

- [ ] **Step 3: Escrever RED dos eventos pós-commit**

Testar com registrador de ordem que `commit` aparece antes de qualquer emissão, que há exatamente um `novo_pedido_cozinha` por lote com `{ pedido_id, comanda_id }`, que `comanda_atualizada`/`comandas_lista_atualizada` continuam sendo emitidos e que um emitter que lança erro não rejeita a operação já confirmada.

Run: `node --test src/modules/pedidos/pedidos.realtime.test.js`

Expected: FAIL por helper inexistente.

- [ ] **Step 4: Implementar o helper e usá-lo nas duas bordas**

`emitirPedidoConfirmado` encapsula `try/catch` por evento. O wrapper administrativo chama-o somente depois de `await trx.commit()`. O público substitui suas emissões duplicadas pelo helper, acrescentando seu evento `publico_atualizado` com o mesmo `pedido_id`. Replay idempotente não emite novamente.

- [ ] **Step 5: Confirmar GREEN e suíte**

Run: `node --test src/modules/pedidos/pedidos.realtime.test.js src/modules/pedidos/pedidos.service.test.js src/modules/publico/publico.utils.test.js`

Expected: PASS.

Run: `node --test --test-force-exit`

Expected: suíte completa passa.

- [ ] **Step 6: Commit**

```bash
git add src/modules/pedidos src/modules/publico/publico.service.js src/modules/itens-comanda/itens-comanda.service.js
git commit -m "feat(realtime): publica pedidos em lote após commit"
```

---

### Task 5: Criar o modelo puro e persistente do rascunho

**Repository:** frontend (`comandas-lanchonete-frontend/`)

**Files:**
- Create: `src/lib/admin-order-draft.mjs`
- Create: `src/lib/admin-order-draft.test.mjs`

**Interfaces:**
- Consumes: `gerarIdempotencyKey` de `src/lib/public-session.mjs` apenas na borda de envio, não no modelo.
- Produces: funções puras de rascunho/storage e o formato `{ itens, idempotency_key }`.

- [ ] **Step 1: Escrever RED das regras do rascunho**

Cobrir: múltiplos itens; soma por produto+observação normalizada; diferença de caixa mantém linhas distintas; edição de quantidade/observação; consolidação depois de editar; remoção; totais; limites 1–50; namespace por usuário+comanda; JSON inválido retorna rascunho vazio; F5 restaura itens e chave.

```js
const primeiro = adicionarItemRascunho(
  { itens: [], idempotency_key: null },
  produto,
  1,
  '  Sem cebola ',
  () => 'linha-1'
);
const somado = adicionarItemRascunho(primeiro, produto, 2, 'Sem cebola', () => 'linha-2');
assert.equal(somado.itens.length, 1);
assert.equal(somado.itens[0].quantidade, 3);
assert.equal(somado.itens[0].observacao, 'Sem cebola');
assert.equal(chaveStorageRascunho(4, 9), 'lanchonete:pedido-rascunho:4:9');
```

Run: `node --test src/lib/admin-order-draft.test.mjs`

Expected: FAIL porque o módulo não existe.

- [ ] **Step 2: Implementar o modelo mínimo**

Exportar exatamente:

```js
normalizarObservacao(valor)
criarRascunhoVazio()
adicionarItemRascunho(rascunho, produto, quantidade, observacao, gerarLinhaId)
editarItemRascunho(rascunho, linhaId, patch)
removerItemRascunho(rascunho, linhaId)
calcularTotaisRascunho(itens)
chaveStorageRascunho(usuarioId, comandaId)
lerRascunho(storage, usuarioId, comandaId)
salvarRascunho(storage, usuarioId, comandaId, rascunho)
limparRascunho(storage, usuarioId, comandaId)
```

Cada linha tem `{ linha_id, produto_id, nome, preco_estimado, quantidade, observacao }`. Toda mutação recebe e devolve o rascunho completo com novas estruturas e `idempotency_key: null`, porque o conteúdo mudou.

- [ ] **Step 3: Confirmar GREEN e regressão**

Run: `node --test src/lib/admin-order-draft.test.mjs`

Expected: PASS, sem warnings.

Run: `npm test`

Expected: todos os testes frontend passam.

- [ ] **Step 4: Commit**

```bash
git add src/lib/admin-order-draft.mjs src/lib/admin-order-draft.test.mjs
git commit -m "feat(frontend): adiciona rascunho persistente do garçom"
```

---

### Task 6: Implementar cliente e controlador resiliente de envio

**Repository:** frontend (`comandas-lanchonete-frontend/`)

**Files:**
- Create: `src/services/pedidos.service.js`
- Create: `src/lib/admin-order-submit.mjs`
- Create: `src/lib/admin-order-submit.test.mjs`

**Interfaces:**
- Consumes: `{ itens, idempotency_key }` da Task 5 e `gerarIdempotencyKey`.
- Produces: `criarPedidoAdmin(payload)` e `criarControladorEnvioPedido(deps)`.

- [ ] **Step 1: Escrever RED do payload e retry**

Com storage e request fakes, testar que o payload contém somente:

```js
{
  comanda_id,
  idempotency_key,
  itens: [{ produto_id, quantidade, observacao }]
}
```

Cobrir: chave gerada/salva antes da primeira request; timeout e erro mantêm storage/chave; retry inalterado reutiliza a chave; sucesso limpa; duas chamadas concorrentes executam uma única request e compartilham a promise; rascunho vazio não envia; `limparSeComandaFechada('Paga'|'Cancelada'|'Aguardando Pagamento')` remove o storage.

Run: `node --test src/lib/admin-order-submit.test.mjs`

Expected: FAIL por módulo inexistente.

- [ ] **Step 2: Implementar o cliente HTTP**

```js
export async function criarPedidoAdmin(payload) {
  const response = await api.post('/pedidos/admin', payload);
  return response.data?.data;
}
```

- [ ] **Step 3: Implementar o controlador puro**

`criarControladorEnvioPedido({ storage, usuarioId, comandaId, gerarChave, request })` mantém uma `promisePendente` privada e expõe:

```js
{
  enviar(rascunho),
  estaEnviando(),
  limparSeComandaFechada(status)
}
```

`enviar` persiste a chave antes da rede, preserva o rascunho em qualquer rejeição e limpa somente quando a resposta resolve. Se uma mutação da Task 5 zerou a chave, gerar outra antes de enviar.

- [ ] **Step 4: Confirmar GREEN e regressão**

Run: `node --test src/lib/admin-order-submit.test.mjs src/lib/admin-order-draft.test.mjs`

Expected: PASS.

Run: `npm test`

Expected: todos os testes passam.

- [ ] **Step 5: Commit**

```bash
git add src/services/pedidos.service.js src/lib/admin-order-submit.mjs src/lib/admin-order-submit.test.mjs
git commit -m "feat(frontend): envia pedido administrativo com retry"
```

---

### Task 7: Transformar o modal de produtos em carrinho em lote

**Repository:** frontend (`comandas-lanchonete-frontend/`)

**Files:**
- Modify: `src/components/modals/produtosComanda/index.jsx`
- Modify: `src/components/modals/produtosComanda/index.module.css`
- Modify: `src/app/admin/comandas/[id]/ComandaDetalhesClient.jsx`
- Modify: `src/lib/admin-order-draft.test.mjs`
- Modify: `src/lib/admin-order-submit.test.mjs`

**Interfaces:**
- Consumes: módulos das Tasks 5–6.
- Produces: `ProdutosComandaModal({ aberto, onFechar, comandaId, usuarioId, statusComanda, onAtualizar })`.

- [ ] **Step 1: Escrever os testes RED para toda lógica que o modal consumirá**

Adicionar aos testes puros os casos finais da UI: alteração de observação consolida linhas equivalentes, edição após tentativa invalida a chave, erro com `response.data.details` pode ser formatado sem perder o rascunho, comanda não `Aberta` limpa, clique concorrente chama API uma vez. A produção JSX não deve conter regra não exercitada nesses módulos.

Run: `node --test src/lib/admin-order-draft.test.mjs src/lib/admin-order-submit.test.mjs`

Expected: ao menos um novo caso FAIL pelo comportamento ainda ausente.

- [ ] **Step 2: Integrar usuário e status na tela da comanda**

Em `ComandaDetalhesClient`, trocar para `const { user, hasPermission } = useAuth()` e passar:

```jsx
<ProdutosComandaModal
  aberto={modalProdutosAberto}
  onFechar={() => setModalProdutosAberto(false)}
  comandaId={comanda.id}
  usuarioId={user?.id}
  statusComanda={comanda.status}
  onAtualizar={atualizar}
/>
```

Se um evento/API mudar o status para algo diferente de `Aberta`, o modal recebe o novo status e limpa seu storage.

- [ ] **Step 3: Substituir gravação item a item por rascunho local**

Remover do modal os imports/chamadas de `adicionarItemComanda` e `removerItemComanda`. Ao abrir, restaurar por `usuarioId + comandaId`; ao fechar, não limpar. Adicionar produto apenas atualiza/persiste o rascunho. Cada linha do resumo deve oferecer:

- quantidade editável de 1 a 50;
- observação editável com `maxLength={255}`;
- remoção local pelo `linha_id`;
- subtotal estimado.

Usar `gerarIdempotencyKey` como gerador de `linha_id` e como gerador da chave de envio, por chamadas separadas.

- [ ] **Step 4: Implementar rodapé e confirmação do lote**

Trocar “Total adicionado” por “Valor estimado”, mostrar total de unidades e o texto “O preço final será atualizado no envio.”. Trocar “Concluir” por “Enviar pedido”. O botão fica desabilitado com rascunho vazio ou enquanto `estaEnviando()`; durante a promise, mostrar spinner e “Enviando...”.

No sucesso: limpar estado/storage, `toast.success('Pedido enviado para a cozinha.')`, aguardar `onAtualizar()`, fechar modal. No erro: manter estado/storage e mostrar `error.response?.data?.details` (índice/produto/mensagem) quando houver, com fallback para `error.response?.data?.message`.

- [ ] **Step 5: Ajustar CSS responsivo sem criar nova tela**

Reutilizar `summary`, `summaryItem`, `summaryFooter` e `mobileFooter`; adicionar apenas classes focadas para editor de linha, observação, totais e estado de envio. Preservar desktop e bottom sheet mobile existentes.

- [ ] **Step 6: Confirmar GREEN, lint focado e build**

Run: `npm test`

Expected: todos os testes frontend passam.

Run: `npx eslint src/components/modals/produtosComanda/index.jsx "src/app/admin/comandas/[id]/ComandaDetalhesClient.jsx" src/services/pedidos.service.js src/lib/admin-order-draft.mjs src/lib/admin-order-submit.mjs`

Expected: nenhum erro novo nos arquivos alterados. Se a regra preexistente `react-hooks/set-state-in-effect` ainda atingir a tela da comanda, corrigir apenas a ocorrência tocada sem ampliar para os outros 22 erros de baseline.

Run: `npm run build`

Expected: build completo passa (o acesso de rede pode ser necessário para `next/font`).

- [ ] **Step 7: Commit**

```bash
git add src/components/modals/produtosComanda/index.jsx src/components/modals/produtosComanda/index.module.css "src/app/admin/comandas/[id]/ComandaDetalhesClient.jsx" src/lib/admin-order-draft.test.mjs src/lib/admin-order-submit.test.mjs
git commit -m "feat(frontend): transforma modal em carrinho de pedido"
```

---

## Verificação final da branch

Backend:

```bash
node --test --test-force-exit
```

Frontend:

```bash
npm test
npx eslint src/components/modals/produtosComanda/index.jsx "src/app/admin/comandas/[id]/ComandaDetalhesClient.jsx" src/services/pedidos.service.js src/lib/admin-order-draft.mjs src/lib/admin-order-submit.mjs
npm run lint
npm run build
```

Não executar a migration contra o banco configurado no `.env` sem confirmar que é um banco descartável de desenvolvimento/teste. A migration é verificada por seu teste comportamental com fake e deve ser aplicada manualmente no ambiente correto antes do teste end-to-end.
