# Etapa 5 — Embalagens e fichas técnicas

Backend e frontend: feat/estoque-fichas-tecnicas, derivados de feat/estoque-movimentacoes. Não mesclar na main sem autorização.

## API
Leituras exigem estoque.listar; alterações exigem estoque.configurar.
- GET /api/estoque/itens/:id/embalagens
- POST /api/estoque/itens/:id/embalagens { nome, fator }
- PATCH /api/estoque/embalagens/:id/status { ativo }
- GET /api/estoque/fichas?termo=&ativo=true&pagina=1&limite=10
- GET /api/estoque/fichas/:id (id do produto comercializado)
- PUT /api/estoque/fichas/:id { itens: [{ item_estoque_id, quantidade }] }

## Embalagens
O fator é quantidade de unidade base por embalagem; positivo, até três casas decimais e inteiro para UN. Nome e fator são imutáveis. Para corrigir, inativar e cadastrar uma nova embalagem de nome distinto.
A interface de movimentações busca embalagens ativas, multiplica a quantidade inteira de embalagens pelo fator com aritmética inteira e mostra o total em unidade base. Envia o total convertido ao serviço já existente, que valida sinal, precisão, saldo e idempotência. O histórico armazena a quantidade base, não uma discriminação da embalagem de compra. A tentativa pendente conserva o payload convertido, não recalcula fatores no reenvio.

## Fichas
Uma ficha vincula um produto vendido a até 100 mercadorias, com consumo positivo por unidade vendida. Ficha vazia significa sem controle. Fator de consumo respeita a unidade base. O PUT substitui todos os vínculos em uma única transação; produto bloqueado primeiro, mercadorias em ordem de ID depois. Vínculos somente com mercadorias ativas. Alterações auditadas.
A disponibilidade estimada de um produto isolado é o menor inteiro de saldo dividido pelo consumo de cada insumo. Produtos sem ficha retornam null. Produtos com insumo indisponível retornam zero. Produtos com insumos compartilhados não têm reservas individuais; disponibilidade é apenas estimativa, não garantia de venda simultânea.
O helper prepararConsumoVenda(trx, linhas) bloqueia os produtos em ordem de ID, lê fichas e calcula consumo agregado em unidade base, além de detalhe por linha. Na etapa seguinte, chamar dentro da transação de pedidos/vendas, registrar movimentos com bloqueio e preservar consumo original por linha para estornos. Não usar ficha atual para devolver estoque de venda antiga.

## Frontend
/admin/estoque/fichas: busca paginada de produtos e insumos, edição de fichas, disponibilidade estimada, cadastro e ativação/inativação de embalagens.
/admin/estoque/movimentacoes: escolha de embalagem e prévia da conversão.
Acesso pelo painel de estoque; ações de edição condicionadas a estoque.configurar.

## Validação pendente
A migration 021 e seed 011 continuam necessárias; nenhuma tabela nova.
Testar cadastro de caixa de 24, entrada de 3 caixas (72 UN), pacote de 0,125 KG e lançamento de 3 pacotes (0,375 KG), reenvio, ingrediente compartilhado, ficha vazia, inativação e permissões.
Backend: node --test src/modules/estoque/fichas.validation.test.js
Frontend: node --test src/lib/estoque-fichas.test.mjs src/lib/estoque-movimentacoes.test.mjs
Executar também npm test e build em ambiente de homologação.

Nesta etapa não foi feita baixa automática de pedidos ou vendas, não foi alterado o cardápio público e não foi persistido snapshot por linha de venda. Nenhum teste, build, migration ou deploy foi executado.
