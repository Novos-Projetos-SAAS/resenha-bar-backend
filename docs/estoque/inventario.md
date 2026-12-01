# Etapa 8 — Inventário físico

Backend e frontend: feat/estoque-inventario, derivados de feat/estoque-vendas-rapidas.
Não mesclar na main sem autorização.

Migration 024 cria estoque_inventarios e estoque_inventarios_itens. Cada conferência contém até 200 mercadorias selecionadas, snapshots de nome, unidade, saldo e ID da última movimentação. Contagens são editáveis somente enquanto aberta; o encerramento torna a conferência imutável. O histórico conserva a contagem final de cada item, não todas as versões intermediárias do rascunho. Criação, contagem, revisão, finalização e cancelamento são registrados em logs.

## API
Todas as rotas exigem estoque.listar e estoque.inventario.
- GET /api/estoque/inventarios?pagina=1&limite=10&status=ABERTO
- GET /api/estoque/inventarios/:id
- POST /api/estoque/inventarios { chave, itens: [1,2], observacao }
- PUT /api/estoque/inventarios/:id/contagens { versao, itens: [{ item_estoque_id:1, contagem:"0" }] }
- PATCH /api/estoque/inventarios/:id/revisar { versao }
- PATCH /api/estoque/inventarios/:id/finalizar { versao, motivo } — exige também estoque.ajustar
- PATCH /api/estoque/inventarios/:id/cancelar { versao, motivo }

A chave de criação é idempotente por usuário; a interface conserva o payload na tela durante a tentativa. Após recarregar o navegador, consultar a lista antes de criar outro inventário. Versão impede sobrescrita de edição simultânea. Zero é contagem válida; null é não contado. Quantidades em unidade base, até três casas decimais, inteiras para UN.

## Conferência
Inicie a conferência preferencialmente fora do horário de vendas. Não há bloqueio operacional permanente de mercadorias. Salvar contagem e finalizar verificam saldo e última movimentação, inclusive quando o saldo voltou ao mesmo valor. Revisar referências limpa contagens afetadas, exigindo nova contagem física. Finalização bloqueia as mercadorias em ordem de ID, exige todas contadas e referências atuais, registra diferenças em uma única operação AJUSTE com origem INVENTARIO, referência do inventário e justificativa. Sem diferença, finaliza sem movimentação. Repetição de finalizar um inventário finalizado não aplica outro ajuste. Cancelamento não altera estoque. Rollback da migration bloqueado se houver inventários.

## Frontend
/admin/estoque/inventario, link no painel, seleção paginada, contagens salvas, divergências, revisão, aprovação e histórico.

## Homologação
Aplicar migrations 021–024 e seed 011 em banco isolado. Testes escritos:
- backend: node --test src/modules/estoque/inventario.validation.test.js
- frontend: node --test src/lib/estoque-inventario.test.mjs
- npm test e npm run build conforme projeto.
- Conferência sem divergência, sobra, falta, saldo zero, KG/ML fracionário, cancelamento, recarregar rascunho, versão desatualizada, permissão ausente.
- Venda/entrada entre referência, contagem e finalização; entrada seguida de saída igual; duas conferências disputando o mesmo item; replay de criação/encerramento; rollback em falha.
- Conferir histórico da operação de ajuste e imutabilidade após encerramento.
Não foram executados testes, migrations, builds ou deploys.
