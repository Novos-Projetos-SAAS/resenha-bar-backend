# Estoque — etapa 4: movimentações manuais e histórico

Branches backend/frontend: feat/estoque-movimentacoes, derivadas de feat/estoque-mercadorias. Não mesclar na main sem autorização.

## API
- POST /api/estoque/movimentacoes: estoque.entrada para INICIAL e COMPRA; estoque.saida para PERDA, VENCIMENTO, CONSUMO_INTERNO, CORTESIA e DEVOLUCAO_FORNECEDOR; estoque.ajustar para AJUSTE.
- GET /api/estoque/movimentacoes: estoque.historico; filtros termo, tipo, item_estoque_id, fornecedor_id, inicio, fim, pagina, limite.
- GET /api/estoque/operacoes/:id: estoque.historico; detalhes e todas as linhas da operação.

Exemplo:
```json
{"tipo":"COMPRA","chave_idempotencia":"c0a80123-1111-4222-8333-123456789abc","fornecedor_id":1,"origem_tipo":"NOTA_FISCAL","origem_referencia":"000123","ocorrido_em":"2026-11-29T10:00:00-03:00","itens":[{"item_estoque_id":1,"quantidade":"72"},{"item_estoque_id":2,"quantidade":"2.500"}]}
```

Quantidades em unidade base e strings decimais. Entrada positiva, saída negativa; ajuste aceita ambos em itens diferentes. Motivo obrigatório para saídas e ajustes. Fornecedor e referência opcionais. Máximo de 200 linhas. Identidade vem do token e chave tem namespace por usuário. O servidor rejeita tipos automáticos e campos internos no POST manual. Repetição exata retorna 200, nova operação 201; chave com conteúdo diferente retorna 409. Toda operação é atômica. Sem exclusão ou edição de histórico.

Histórico ordenado por ID de movimentação decrescente (ordem do registro); filtros de data usam ocorrência no fuso America/Sao_Paulo. Nome e unidade da mercadoria são snapshots; nome do responsável e fornecedor vêm dos cadastros atuais. Data de ocorrência e registro são distintas. A data retroativa não reescreve saldos históricos. Ajustes são deltas, não contagens físicas; inventário terá fluxo específico.

## Interface
/admin/estoque/movimentacoes, acessível pelo painel de estoque, com formulário de múltiplos itens, seleção de fornecedor, origem/documento, histórico e detalhes. Link de histórico por mercadoria. A interface requer estoque.listar e respeita permissões específicas de escrita e histórico.
O envio persiste payload e chave em localStorage por usuário antes da requisição. Reenvio de tentativa pendente conserva ambos; descarte exige confirmação do operador. Não é garantia de sincronização entre abas/dispositivos; validar histórico antes de descartar. Data manual usa horário de Brasília (UTC-3 no período atual).

## Homologação
Usar banco isolado com migration 021 e seed 011. Nenhuma migration nova.
- Backend: node --test src/modules/estoque/movimentacoes.validation.test.js; npm test.
- Frontend: node --test src/lib/estoque-movimentacoes.test.mjs; npm test; npm run build.
- Entrada de múltiplas mercadorias, saldo inicial repetido, saída insuficiente, rollback de operação com uma linha inválida, concorrência, idempotência após timeout e recarga, permissões, documento opcional e filtros de datas.
- Histórico deve mostrar saldos antes/depois, responsável, documento, fornecedor, motivo e datas.
- Conferir navegação e responsividade.

Embalagens e fichas técnicas, estornos vinculados a vendas, integração automática de vendas e inventário permanecem nas etapas seguintes. Testes, migrations e builds não executados nesta entrega.
