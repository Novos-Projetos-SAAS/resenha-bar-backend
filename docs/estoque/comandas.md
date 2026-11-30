# Etapa 6 — Comandas e QR Code

Backend e frontend: feat/estoque-comandas, derivados de feat/estoque-fichas-tecnicas.
Não mesclar na main sem autorização.

## Migração
022 cria estoque_consumos_comanda, com consumo positivo por item da comanda e mercadoria, FK da operação de baixa original, unicidade por par e proteção de histórico contra edição/exclusão. Não retroage sobre itens anteriores à migration.

## Fluxo de pedidos
PedidosService.persistirNoContexto mantém o replay antes de qualquer nova gravação. Depois de bloquear comanda e produtos, insere pedido/itens, agrega consumo por mercadoria, registra uma operação PEDIDO_COMANDA ou PEDIDO_QR e salva os snapshots por item, na mesma transação. Se faltar saldo, falha 409 e o chamador faz rollback inclusive de mesa/comanda criada no primeiro pedido público. Produtos sem ficha não baixam estoque. Fechamento/pagamento não baixa novamente.

Os POST /api/itens-comanda e /api/itens-comanda/admin passam pelo mesmo núcleo de pedidos. A primeira rota, antes pública, passa a exigir autenticação e itens_comanda.adicionar. POST /api/comandas também passa a exigir autenticação e comandas.abrir. O autoatendimento moderno continua via sessão QR /api/publico/pedidos. O adaptador legado aceita idempotency_key e mantém data.item; clientes antigos sem chave recebem uma chave nova por requisição, portanto não possuem proteção de retry entre requisições. O painel legado atualizado envia chave e conserva a mesma na tentativa de conteúdo idêntico enquanto o componente permanece montado. A modalidade de lote mantém a proteção de rascunho existente.

## Disponibilidade
Os dois cardápios públicos ocultam produtos cuja ficha tenha insumo inativo ou insuficiente para uma unidade. GET /api/produtos?somente_disponiveis=true filtra os produtos comercializáveis e mantém a paginação coerente; o cadastro normal não é afetado. A interface de pedidos usa o filtro. O cardápio QR atualiza via sincronização operacional e após conflito 409. O saldo exibido é informativo; a confirmação transacional é a fonte de verdade, inclusive para insumos compartilhados.

## Cancelamento / devolução
DELETE /api/itens-comanda/:id e PATCH /api/comandas/:id/cancelar aceitam corpo opcional:
{ "repor_estoque": true, "motivo": "Mercadoria devolvida intacta" }

Sem confirmação explícita, mantém a baixa. Reposição exige estoque.estornar, além da permissão original de remoção/cancelamento, e justificativa. Remoção individual pode repor todos os insumos originais se fisicamente recuperados; cancelamento global repõe somente itens que ainda estão pendentes e não foram removidos. Se apenas parte dos insumos retornou, usar ajuste justificado após confirmar contagem física; não devolver toda a ficha. Sem snapshot (pedido antigo ou produto sem ficha), não cria devolução fictícia.

O estorno usa os snapshots imutáveis, nunca a ficha atual. É vinculado à operação original, tem chave específica por item e limite cumulativo por mercadoria. Os fluxos de devolução bloqueiam todas as mercadorias em ordem de ID antes de registrar os estornos. Mercadorias inativas devem ser reativadas antes de reposição. As alterações de status/remoção de itens bloqueiam comanda antes dos itens. O pagamento não cria baixa adicional.

## Homologação
Ainda não executada. Aplicar migration 021 e 022 e seed 011 em banco exclusivo do Resenha Bar. Testes escritos/adaptados:
- node --test src/modules/estoque/consumo-comanda.service.test.js src/modules/estoque/estoque.service.test.js
- npm test (backend e frontend), npm run build (frontend)
- pedido administrativo/QR/legado com produto sem ficha, produto com ficha e ingredientes compartilhados
- compra, baixa, rejeição por insuficiência e replay com a mesma chave
- dois pedidos simultâneos disputando saldo; rollback integral de primeiro pedido público
- ficha alterada entre pedido e estorno; remoção repetida, devolução sem permissão, cancelamento com e sem reposição e com itens preparados
- cardápio e painel sem produtos esgotados; atualização depois de reposição
- verificar compatibilidade de clientes antigos que utilizavam POST público legado e concorrência entre abertura/fechamento e sessões públicas.

Não integra venda rápida nesta etapa. Próxima branch: feat/estoque-vendas-rapidas.
