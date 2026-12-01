# Etapa 7 — Venda rápida e estornos

Backend e frontend: feat/estoque-vendas-rapidas, derivados de feat/estoque-comandas. Não mesclar na main sem autorização.

## Migração 023
- vendas_idempotencia: vínculo imutável entre usuário, chave, hash do conteúdo e venda; chave primária composta, venda única.
- estoque_consumos_venda: snapshot imutável do consumo por linha de venda e insumo, vinculado à operação de baixa.
- Rollback bloqueado se houver registros, para evitar perda de rastreabilidade. Não retroage sobre vendas anteriores.

## Finalização
POST /api/caixa/venda-rapida exige idempotency_key (16 a 100 caracteres ASCII alfanuméricos, hífen ou sublinhado). O frontend atualizado gera e persiste a chave junto do payload por usuário antes de enviar. Clientes externos antigos precisam ser atualizados; o servidor rejeita ausência de chave.
A busca por replay ocorre antes da validação de caixa e preços atuais. Mesma chave e conteúdo retorna a venda registrada (HTTP 200, repetida=true), inclusive se o caixa foi fechado ou a venda cancelada. Conteúdo diferente retorna 409. Nova venda retorna HTTP 201.
O hash considera itens normalizados, observação e pagamento; reenvie o mesmo payload, sem reordenar linhas ou trocar representação numérica.
A venda bloqueia caixa e produtos em ordem de ID, valida categoria ativa, preço e pagamento, insere venda/linhas, calcula consumo agregado pelas fichas, registra baixa e snapshots, registra pagamentos, movimentos financeiros, idempotência e log na mesma transação. Sem ficha, não baixa. Insuficiência de estoque desfaz toda a operação.
Catálogo da venda rápida usa somente_disponiveis=true. Disponibilidade consultada não garante saldo na confirmação.

## Cancelamento
PATCH /api/vendas/:id/cancelar:
```json
{"motivo":"Lançamento incorreto","repor_estoque":true,"motivo_reposicao":"Mercadoria devolvida intacta"}
```
Motivo financeiro obrigatório (3 a 255 caracteres); reposição opcional, padrão falso. Reposição exige estoque.estornar além de vendas.cancelar, e justificativa específica. Mantém a restrição de caixa original aberto.
Devolve apenas consumo registrado originalmente; ficha atual não é consultada. Devolução integral dos insumos controlados da venda, limitada à baixa original. Se só parte voltou, manter baixa e registrar ajuste justificado pela quantidade fisicamente recuperada. Vendas antigas sem snapshot não geram devolução fictícia. A resposta inclui estoque_reposto para distinguir reposição efetiva.
Estorno de estoque e financeiro são atômicos. Uma segunda tentativa de cancelar venda já cancelada é rejeitada pelo fluxo existente.

## Frontend
Tentativa persistida localmente antes do envio, por usuário, com reenvio do mesmo conteúdo/chave. Se não houver armazenamento disponível, bloqueia confirmação; se houver resultado incerto, exige resolver ou descartar explicitamente após conferência do histórico. A proteção contra duplicidade é por chave, não por conteúdo de vendas independentes. O armazenamento local não é compartilhado entre dispositivos e não substitui a verificação do histórico; janelas simultâneas não têm mutex distribuído.
O replay de venda cancelada não é apresentado como nova venda. O cancelamento solicita confirmação de devolução física aos operadores autorizados.

## Homologação pendente
Aplicar 021, 022 e 023 e seed 011 em banco exclusivo. Testes escritos:
- node --test src/modules/vendas/vendas-idempotencia.test.js src/modules/estoque/consumo-venda.service.test.js
- npm test nos dois projetos; npm run build no frontend.
- Venda simples e com múltiplos pagamentos, produto sem ficha, ingredientes compartilhados e saldo insuficiente.
- Disputa simultânea pelo saldo entre comanda e venda rápida; conferir rollback de caixa, itens e estoque.
- Reenvio mesmo payload após timeout, reload e fechamento do caixa; conflito de chave; replay de venda cancelada.
- Cancelamento com/sem devolução, mudança posterior da ficha, venda antiga sem snapshot, permissão ausente, caixa fechado e tentativa repetida.
- Armazenamento indisponível, recuperação de tentativa, erro de validação e atualização do catálogo.
Não foram executados testes, builds, migrations ou deploys. Próxima etapa: inventário e conferência física.
