# MVP Public QR Ordering Flow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implementar o fluxo público completo por QR, com sessões por dispositivo, participantes, pedido transacional/idempotente, KDS com solicitante, Home pública e experiência mobile-first.

**Architecture:** Criar um domínio `/api/publico` isolado das rotas administrativas. O backend valida QR e emite token de sessão com hash persistido; o primeiro pedido cria comanda/participante/itens e ocupa a mesa numa única transação, enquanto pedidos posteriores reutilizam a comanda. O frontend usa `/`, `/m/[token]` e `/m/[token]/cardapio`, persistindo somente o token de sessão e carrinho local no navegador.

**Tech Stack:** Node.js, Express 5, Knex/PostgreSQL, Socket.IO, Next.js 16, React 19, Axios, CSS Modules, lucide-react.

**Spec:** `docs/superpowers/specs/2026-09-03-mvp-public-qr-flow.md`

## Global Constraints

- JavaScript, sem TypeScript.
- Não quebrar rotas administrativas existentes.
- Backend é autoridade de preço/status/disponibilidade.
- Não criar comanda ao criar sessão.
- Uma comanda ativa por mesa.
- Primeiro pedido é transacional e idempotente.
- Sessão expira/revoga após encerramento e exige novo QR.
- Cada participante vê somente seus pedidos; todos veem somente total/status da comanda.
- QR legado `/cardapio?token=...` deve continuar funcionando via redirecionamento.

---

### Task 1: Regras puras e harness de teste backend

**Files:**
- Create: `src/modules/publico/publico.utils.js`
- Create: `src/modules/publico/publico.utils.test.js`
- Modify: `package.json`

**Interfaces:**
- Produces: `hashToken(token)`, `validarNomePublico(nome)`, `validarItensPedido(itens)`, `agruparStatusPedido(statusItens)`.

- [ ] Escrever testes Node `node:test` cobrindo hash determinístico, nome obrigatório/limites, itens/quantidades e agregação de status.
- [ ] Rodar `node --test src/modules/publico/publico.utils.test.js` e confirmar RED.
- [ ] Implementar o mínimo em `publico.utils.js`.
- [ ] Rodar novamente e confirmar GREEN.
- [ ] Atualizar `npm test` para `node --test` e executar suíte.
- [ ] Commit: `test: add public flow rule coverage`.

### Task 2: Banco para participantes, sessões e pedidos

**Files:**
- Create: `src/database/migrations/20260903130000_018_criar_fluxo_publico_qr.js`

**Interfaces:**
- Produces: tabelas `comanda_participantes`, `sessoes_publicas`, `pedidos`, FK `itens_comanda.pedido_id` e valor ENUM `Pronto`.

- [ ] Escrever migration com índices/uniques/FKs e rollback seguro.
- [ ] Validar sintaxe com `node --check`.
- [ ] Commit: `feat: add public qr ordering schema`.

### Task 3: API pública e middleware de sessão

**Files:**
- Create: `src/modules/publico/publico.middleware.js`
- Create: `src/modules/publico/publico.service.js`
- Create: `src/modules/publico/publico.controller.js`
- Create: `src/modules/publico/publico.routes.js`
- Modify: `src/routes/index.js`

**Interfaces:**
- Produces endpoints especificados no spec e `req.sessaoPublica` para rotas autenticadas por `X-Session-Token`.

- [ ] Implementar validação do QR/mesa/comanda ativa.
- [ ] Implementar criação de sessão livre e adesão confirmada a comanda ocupada.
- [ ] Implementar cardápio autorizado apenas por sessão.
- [ ] Implementar primeiro pedido transacional e pedidos subsequentes com idempotência.
- [ ] Implementar meus pedidos/resumo/solicitar conta.
- [ ] Emitir atualização de cozinha/comanda após commit.
- [ ] Validar sintaxe dos arquivos.
- [ ] Commit: `feat: add public qr ordering api`.

### Task 4: Dados públicos, QR novo e invalidação de sessão

**Files:**
- Modify: `src/modules/dados-empresa/dados-empresa.service.js`
- Modify: `src/modules/dados-empresa/dados-empresa.controller.js`
- Modify: `src/modules/mesas/mesas.service.js`
- Modify: `src/modules/comandas/comandas.service.js`

**Interfaces:**
- Produces dados públicos opcionais de branding/horários; QR gerado para `/m/{token}`; revogação das sessões ao pagar/cancelar.

- [ ] Expor apenas DTO público seguro.
- [ ] Atualizar geração de QR.
- [ ] Revogar sessões na mesma transação de fechamento/cancelamento.
- [ ] Validar sintaxe.
- [ ] Commit: `feat: integrate public sessions with establishment lifecycle`.

### Task 5: KDS com solicitante e status Pronto

**Files:**
- Modify: `src/modules/itens-comanda/itens-comanda.service.js`
- Modify frontend: `comandas-lanchonete-frontend/src/app/admin/cozinha/CozinhaClient.jsx`

**Interfaces:**
- KDS recebe `pedido_id` e `solicitante_nome` e transições `Pendente → Preparando → Pronto → Entregue`.

- [ ] Ajustar query e eventos do backend.
- [ ] Ajustar botões/rótulos do KDS.
- [ ] Validar sintaxe backend e lint/build frontend quando disponível.
- [ ] Commits separados por repositório.

### Task 6: Utilitários e serviço público frontend

**Files:**
- Create: `comandas-lanchonete-frontend/src/lib/public-session.mjs`
- Create: `comandas-lanchonete-frontend/src/lib/public-session.test.mjs`
- Create: `comandas-lanchonete-frontend/src/services/publico.service.js`

**Interfaces:**
- Produces extração de token QR, armazenamento de sessão/carrinho e chamadas `/api/publico`.

- [ ] Testar extração de QR legado/novo e chaves de persistência.
- [ ] Implementar utilitários.
- [ ] Implementar serviço Axios público com `X-Session-Token`.
- [ ] Commit: `feat: add public session client foundation`.

### Task 7: Home pública + scanner

**Files:**
- Modify: `comandas-lanchonete-frontend/src/app/page.js`
- Modify: `comandas-lanchonete-frontend/src/app/page.module.css`
- Create: `comandas-lanchonete-frontend/src/app/HomeClient.jsx`
- Create: `comandas-lanchonete-frontend/src/components/public/QrScannerModal.jsx`
- Create: `comandas-lanchonete-frontend/src/components/public/QrScannerModal.module.css`

**Interfaces:**
- Home chama `obterEstabelecimentoPublico()` e navega para `/m/[token]` após leitura válida.

- [ ] Criar Home mobile-first com status/contato/endereço/CTA.
- [ ] Scanner usa `getUserMedia` + `BarcodeDetector`; se indisponível/negado, apresenta Google Lens como alternativa.
- [ ] Tratar QR inválido e parada segura da câmera.
- [ ] Commit: `feat: add public landing and qr scanner`.

### Task 8: Entrada da mesa e múltiplos dispositivos

**Files:**
- Create: `comandas-lanchonete-frontend/src/app/m/[token]/page.js`
- Create: `comandas-lanchonete-frontend/src/app/m/[token]/MesaEntryClient.jsx`
- Create: `comandas-lanchonete-frontend/src/app/m/[token]/mesa.module.css`

**Interfaces:**
- Usa `obterMesaPublica`, `criarSessaoPublica`, `obterSessaoAtual` e persiste token por QR.

- [ ] Retomar sessão válida existente.
- [ ] Fluxo mesa livre: confirmação → nome → sessão.
- [ ] Fluxo ocupada: mostrar titular → confirmar acompanhamento → nome → sessão.
- [ ] Negativa bloqueia e orienta funcionário.
- [ ] Commit: `feat: add public table entry flow`.

### Task 9: Cardápio, carrinho, pedidos e conta

**Files:**
- Create: `comandas-lanchonete-frontend/src/app/m/[token]/cardapio/page.js`
- Create: `comandas-lanchonete-frontend/src/app/m/[token]/cardapio/CardapioMesaClient.jsx`
- Create: `comandas-lanchonete-frontend/src/app/m/[token]/cardapio/cardapio.module.css`

**Interfaces:**
- Usa sessão persistida, cardápio autorizado, `POST /pedidos`, `GET /pedidos/me`, `GET /comanda/resumo`, `POST /comanda/solicitar-conta`.

- [ ] Persistir carrinho local por sessão.
- [ ] Permitir quantidade, remoção e observação.
- [ ] Exibir confirmação antes do POST.
- [ ] Gerar `crypto.randomUUID()` como idempotency key.
- [ ] Exibir meus pedidos/status e total da comanda.
- [ ] Solicitar conta sem fechar comanda.
- [ ] Tratar sessão encerrada exigindo novo QR.
- [ ] Commit: `feat: add public menu cart and order lifecycle`.

### Task 10: Compatibilidade e verificação final

**Files:**
- Modify: `comandas-lanchonete-frontend/src/app/cardapio/CardapioClient.jsx`

- [ ] Redirecionar `?token=` legado para `/m/[token]`; sem token voltar para `/`.
- [ ] Rodar testes Node disponíveis.
- [ ] Rodar `npm run lint`/`npm run build` se o ambiente permitir.
- [ ] Comparar branches contra `main` e revisar arquivos alterados.
- [ ] Verificar status de CI dos commits finais se houver workflows.
- [ ] Commit: `chore: keep legacy qr links compatible`.
