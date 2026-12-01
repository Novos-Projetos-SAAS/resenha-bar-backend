# Etapa 9 — Reposição e alertas

Backend e frontend: feat/estoque-reposicao, derivados de feat/estoque-inventario.
Não mesclar na main sem autorização.

## Lista de compras
GET /api/estoque/reposicao?pagina=1&limite=20&situacao=BAIXO&categoria_id=1&fornecedor_id=1&termo=cerveja
Exige autenticação e estoque.listar. Retorna mercadorias ativas com saldo <= mínimo; esgotadas primeiro. Sugestão = ideal - saldo, em unidade base, quando ideal informado e diferença positiva; caso contrário null (quantidade a definir). Meta igual ao mínimo pode manter alerta após reposição. Fornecedor preferencial inativo é indicado; não equivale a ordem de compra.
Frontend /admin/estoque/reposicao oferece filtros e cópia textual da lista filtrada, agrupada por fornecedor ativo ou fornecedor a definir; até 1000 registros por cópia. A leitura paginada não é um snapshot transacional de todas as páginas: confira antes de comprar. Nenhum pedido de compra ou pagamento é enviado automaticamente.

## Alertas
Migration 025 adiciona item_estoque_id a notificacoes e índice único parcial para uma notificação pendente por mercadoria.
Cron no servidor executa a reconciliação a cada minuto enquanto o processo estiver ativo. Cada avaliação bloqueia o item, calcula estado atual, resolve alerta anterior em mudança de estado, e cria novo alerta se necessário. Estoque adequado/inativo resolve alerta; saldo zero gera ESTOQUE_ESGOTADO; positivo <= mínimo gera ESTOQUE_BAIXO. Repetição da mesma situação não gera novo alerta. Sem destinatários autorizados não cria alerta; destinatários são materializados na criação conforme estoque.listar e administradores ativos. Novos usuários autorizados podem consultar a lista de compras imediatamente, mas não recebem retroativamente alertas já criados. Usuários removidos podem continuar com histórico materializado anterior, conforme a central existente.
A reconciliação é separada da transação de venda: falha no alerta não cancela venda/entrada. Mudanças entre duas avaliações podem não aparecer no sino; histórico das movimentações continua preservado. Reinício do processo retoma reconciliação no próximo minuto. Índice e bloqueio impedem duplicação entre instâncias concorrentes. Socket.IO envia aos destinatários após commit; preferências existentes controlam som, toast e badge. Alertas pendentes continuam visíveis mesmo após 30 dias; demais seguem o filtro anterior.
A central filtra pelos dois novos tipos e navega à lista de compras. A lista de compras consulta o saldo atual independentemente do cron.

## Homologação
Aplicar migrations 021–025 e seed 011 em banco isolado. Backend: node --test src/modules/estoque/reposicao.utils.test.js; frontend: node --test src/lib/estoque-reposicao.test.mjs src/lib/notifications.test.mjs. Executar também npm test/build.
- Item adequado, baixo, esgotado, inativo, mínimo zero, ideal ausente/igual ao mínimo, estoque fracionário.
- Entrada, venda rápida, comanda e ajuste por inventário alterando situação.
- Esperar próxima reconciliação do servidor; verificar alerta, deduplicação, recuperação, escalada e novas entradas em estado baixo.
- Testar acesso permitido/negado, sino, preferências, filtros, exportação textual e fornecedor inativo.
- Testar reinício, concorrência de instâncias, erro de banco ou Socket.IO.
Não foram executados testes, migrations, builds ou deploys. Etapa final: revisão técnica, testes integrados e homologação local.
