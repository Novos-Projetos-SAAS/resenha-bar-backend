# Central de Notificações — Design

## Objetivo

Implementar uma Central de Notificações para funcionários autenticados no painel administrativo, com histórico persistente, destinatários materializados por usuário, tempo real via Socket.IO, leitura por usuário, resolução global, preferências sincronizadas entre dispositivos e navegação para a tela relacionada.

A implementação deve priorizar o MVP: simples, segura e integrada ao fluxo existente, sem Web Push, sem worker dedicado e sem outbox nesta etapa.

## Escopo do MVP

A Central cobre três eventos operacionais:

1. **Novo pedido**
2. **Pedido pronto**
3. **Conta solicitada**

O fluxo público por QR continua separado do administrativo. A Central é exclusiva para usuários autenticados no painel.

## Arquitetura escolhida

A solução será baseada em:

- notificações persistidas no banco;
- destinatários materializados por usuário no momento do evento;
- API HTTP como fonte de verdade para histórico, filtros, badge, leitura e preferências;
- Socket.IO autenticado para atualizações em tempo real por usuário;
- emissão de eventos somente após a operação principal já estar confirmada;
- falhas de notificação ou Socket.IO nunca revertem a ação de negócio que originou o evento.

Não será usado outbox/worker no MVP. Isso fica como evolução futura caso seja necessário garantir entrega durável mesmo em falhas raras da persistência de notificações.

## Modelo de dados

### `notificacoes`

Responsável pelo evento global.

Campos conceituais:

- `id`
- `tipo`
- `titulo`
- `mensagem`
- `pedido_id` nullable
- `comanda_id` nullable
- `mesa_id` nullable
- `dados` JSONB nullable para contexto/navegação
- `resolvida_em` nullable
- `criado_em`
- `atualizado_em` se o padrão atual do projeto exigir

Tipos previstos:

- `NOVO_PEDIDO`
- `PEDIDO_PRONTO`
- `CONTA_SOLICITADA`

### `notificacoes_usuarios`

Materializa os destinatários no momento em que a notificação é criada.

Campos conceituais:

- `notificacao_id`
- `usuario_id`
- `lida_em` nullable
- `criado_em` se necessário para o padrão do projeto

A mesma notificação pode ser recebida por vários usuários. A leitura é individual por usuário; a resolução pertence à notificação global.

### `notificacoes_preferencias`

Configuração 1:1 por usuário, sincronizada entre todos os dispositivos.

Campos conceituais:

- `usuario_id`
- `notificacoes_ativas`
- `mostrar_badge`
- `mostrar_toast`
- `tocar_som`
- timestamps conforme padrão do projeto

Se o usuário ainda não possuir registro de preferências, o comportamento padrão será equivalente a todas as opções ligadas.

As preferências controlam apenas a forma de alerta. A notificação continua sendo persistida e continua disponível na Central mesmo quando todos os alertas estiverem desativados.

## Destinatários por permissão

Os destinatários são calculados no momento do evento e gravados em `notificacoes_usuarios`.

O sistema usa as permissões já existentes; não será criada uma nova permissão `notificacoes.visualizar` no MVP.

Mapeamento:

- **Novo pedido** → usuários com `cozinha.fila`
- **Pedido pronto** → usuários com `comandas.listar`
- **Conta solicitada** → usuários com `comandas.fechar` OU `caixas.visualizar`

Se um usuário ganhar uma permissão depois, não recebe notificações antigas. Se perder a permissão depois, os registros já materializados continuam pertencendo ao histórico dele.

## Dedupe

A criação deve ser idempotente no nível de domínio para impedir duplicidade do mesmo evento lógico.

Regras:

- `NOVO_PEDIDO` é único por `pedido_id`
- `PEDIDO_PRONTO` é único por `pedido_id`
- `CONTA_SOLICITADA` é única por `comanda_id`

A implementação deve usar restrições/índices adequados sempre que possível, e não depender apenas de verificações em memória.

## Gatilhos e resolução

### Novo pedido

Criação:

- uma notificação por `pedido_id`;
- pedidos públicos por QR e pedidos administrativos em lote participam da mesma regra;
- título/mensagem devem identificar mesa/comanda e quantidade de itens de forma curta.

Destinatários:

- `cozinha.fila`.

Navegação:

- tela da Cozinha.

Resolução global:

- resolve quando qualquer item ativo desse pedido deixa `Pendente` e entra em preparação;
- na prática, o evento deixa de ser pendente assim que o preparo começa.

### Pedido pronto

Criação:

- uma notificação por `pedido_id`;
- dispara quando nenhum item ativo do pedido permanece em `Pendente` ou `Preparando`;
- itens ativos podem estar `Pronto` ou `Entregue`;
- itens removidos não participam da decisão.

Destinatários:

- `comandas.listar`.

Navegação:

- comanda específica relacionada ao pedido.

Resolução global:

- resolve quando todos os itens ativos do pedido estiverem `Entregue`.

### Conta solicitada

Criação:

- uma notificação por `comanda_id`.

Destinatários:

- usuários com `comandas.fechar` OU `caixas.visualizar`.

Navegação:

- se o usuário possui `comandas.fechar`, abre a comanda;
- se possui apenas `caixas.visualizar`, abre o caixa;
- se possui ambas, prioriza a comanda.

Resolução global:

- resolve quando a comanda ficar `Paga` ou `Cancelada`.

## Fluxo de persistência e falhas

A operação principal sempre é prioritária.

Fluxo:

1. executar e confirmar a ação de negócio principal;
2. após o `commit`, solicitar a criação/resolução da notificação correspondente;
3. materializar os destinatários conforme permissões vigentes;
4. persistir a notificação e suas relações com usuários;
5. emitir o evento em tempo real para os usuários afetados;
6. capturar e registrar falhas sem reverter a ação de negócio já concluída.

Exemplos de ações que nunca podem ser desfeitas por falha de notificação:

- criação de pedido;
- mudança de status de item;
- entrega;
- fechamento/pagamento/cancelamento de comanda.

No MVP, uma falha rara ao persistir a notificação pode fazer aquele alerta não aparecer. O erro deve ser registrado de forma estruturada para diagnóstico.

## Socket.IO administrativo

O Socket.IO administrativo passa a autenticar o usuário pelo mesmo JWT usado no painel.

Regras:

- o backend valida o JWT no handshake/conexão;
- o servidor determina o `usuario_id` autenticado;
- o servidor adiciona a conexão à sala reservada `usuario:{id}`;
- o cliente nunca informa qual `usuario_id` deseja usar;
- o cliente não pode entrar manualmente em salas `usuario:*`;
- o fluxo público por QR mantém sua autenticação/salas separadas;
- joins genéricos existentes devem bloquear prefixos reservados sem quebrar salas operacionais legítimas como cozinha/comandas.

Múltiplos dispositivos do mesmo funcionário permanecem na mesma sala lógica `usuario:{id}`.

Eventos em tempo real devem suportar pelo menos:

- nova notificação;
- alteração de leitura do próprio usuário;
- resolução global;
- alteração de preferências do usuário.

A API continua sendo a fonte de verdade. O Socket.IO apenas mantém a interface sincronizada com baixa latência.

## Reconexão e backlog

Ao entrar no painel ou reconectar:

- o frontend consulta a API para recuperar badge, histórico e preferências atuais;
- notificações antigas não geram toast nem som;
- toast e som são disparados apenas para notificações novas recebidas após a conexão ativa.

Isso evita uma sequência de alertas antigos depois de login, F5 ou queda temporária de conexão.

## API HTTP

Todas as rotas exigem autenticação administrativa. O `usuario_id` sempre vem do JWT; nunca do corpo/query enviado pelo cliente.

### `GET /api/notificacoes`

Lista as notificações materializadas para o usuário autenticado.

Regras:

- somente últimos 30 dias na interface;
- ordenação mais recente primeiro;
- paginação conforme padrão existente do projeto;
- filtros por estado e tipo.

Filtros de estado:

- Todas
- Não lidas
- Pendentes
- Resolvidas

Filtros de tipo:

- Novo pedido
- Pedido pronto
- Conta solicitada

### `GET /api/notificacoes/resumo`

Retorna pelo menos a contagem usada pelo badge.

O badge conta somente notificações:

- materializadas para o usuário;
- não lidas;
- não resolvidas.

Se `mostrar_badge` estiver desativado, o frontend não exibe o número, embora o backend possa continuar retornando a contagem real.

### `PATCH /api/notificacoes/:id/lida`

Marca como lida somente a relação daquele usuário com a notificação.

O endpoint deve rejeitar tentativa de alterar notificação não materializada para o usuário autenticado.

### `PATCH /api/notificacoes/lidas`

Marca todas as notificações ainda não lidas do usuário autenticado como lidas, independentemente do filtro atualmente selecionado na tela.

### `GET /api/notificacoes/preferencias`

Retorna as preferências efetivas do usuário. Se não houver linha persistida, retorna os padrões como se estivessem todos ligados.

### `PUT /api/notificacoes/preferencias`

Atualiza as preferências do usuário autenticado.

Campos:

- `notificacoes_ativas`
- `mostrar_badge`
- `mostrar_toast`
- `tocar_som`

Após salvar, o backend emite atualização para `usuario:{id}` para sincronizar outras abas/dispositivos.

## Semântica das preferências

As opções são independentes.

Exemplos válidos:

- badge + toast + som;
- badge + toast sem som;
- somente badge;
- sem badge, com toast e som;
- tudo desativado.

`notificacoes_ativas = false` funciona como chave geral para os alertas. Mesmo assim:

- os registros continuam sendo criados;
- a Central continua acessível;
- o usuário pode consultar o histórico manualmente.

Quando `notificacoes_ativas = true`, cada canal respeita seu próprio toggle.

## Frontend

### Header

Adicionar sino de notificações ao `Header` administrativo.

Comportamento:

- badge opcional conforme preferência;
- clique abre dropdown;
- dropdown mostra as 10 notificações mais recentes;
- mistura lidas e não lidas;
- não lidas recebem destaque visual;
- resolvidas continuam visíveis, com aparência de concluídas;
- ação “Marcar todas como lidas”;
- link “Ver todas”.

### Página `/admin/notificacoes`

Exibe histórico dos últimos 30 dias com filtros:

- Todas
- Não lidas
- Pendentes
- Resolvidas
- Novo pedido
- Pedido pronto
- Conta solicitada

Também expõe as preferências do usuário para:

- ativar/desativar notificações;
- mostrar badge;
- mostrar toast;
- tocar som.

As alterações são persistidas no backend e refletidas em todos os dispositivos.

### Clique em notificação

Ao clicar:

1. marcar como lida;
2. atualizar imediatamente a interface;
3. navegar para a tela relacionada.

### Toast e som

Para uma notificação nova recebida em tempo real:

- respeitar `notificacoes_ativas`;
- respeitar `mostrar_toast`;
- respeitar `tocar_som`;
- se o usuário já estiver na tela diretamente relacionada, suprimir somente o toast;
- o som continua permitido conforme preferência;
- sons recebidos muito próximos são agrupados com cooldown aproximado de 3 segundos;
- as notificações continuam distintas no histórico.

## Retenção e histórico

A interface consulta apenas notificações dos últimos 30 dias.

Registros mais antigos:

- não aparecem na Central do MVP;
- não são apagados automaticamente nesta etapa;
- permanecem no banco para histórico/auditoria e possível política futura de retenção.

## Segurança

Requisitos obrigatórios:

- usuário só lê suas próprias relações em `notificacoes_usuarios`;
- usuário só altera sua própria leitura e preferências;
- `usuario_id` nunca é confiado a partir do cliente;
- salas `usuario:*` são controladas pelo servidor;
- socket público não pode acessar salas administrativas;
- destinatários são calculados no backend a partir das permissões reais;
- filtros e IDs relacionados não podem ampliar o escopo de acesso do usuário.

## Testes obrigatórios

### Backend

Cobrir pelo menos:

- criação de destinatários pelas permissões corretas;
- materialização fixa dos destinatários no momento do evento;
- dedupe dos três tipos;
- resolução de Novo pedido;
- gatilho e resolução de Pedido pronto;
- resolução de Conta solicitada;
- leitura individual por usuário;
- marcar todas como lidas;
- isolamento entre usuários;
- preferências padrão e persistidas;
- sincronização de preferências via socket;
- autenticação JWT do Socket.IO;
- impossibilidade de entrar em sala `usuario:{outroId}`;
- múltiplos dispositivos do mesmo usuário;
- emissão apenas pós-commit;
- falha de notificação/realtime não reverte negócio;
- compatibilidade do fluxo público QR.

### Frontend

Cobrir pelo menos:

- badge contabiliza apenas não lidas e não resolvidas;
- badge respeita preferência;
- dropdown mostra 10 recentes;
- marcação individual e em lote;
- filtros da Central;
- preferência de toast/som/badge;
- alteração de preferências refletida em runtime;
- reconexão não reproduz backlog em toast/som;
- toast suprimido na tela relacionada;
- cooldown de som;
- navegação correta por tipo e permissão;
- sincronização entre abas/dispositivos por eventos recebidos.

Antes de considerar a etapa pronta:

- testes completos do backend devem passar;
- testes do frontend devem passar;
- lint/build do frontend devem passar conforme scripts existentes;
- não aplicar migrations automaticamente em banco não descartável durante validação automatizada.

## Fora do escopo

Não implementar nesta etapa:

- Web Push;
- notificações com o navegador fechado;
- service worker de push;
- subscriptions de push;
- outbox/worker/fila dedicada;
- nova permissão específica de notificações;
- exclusão automática de registros com mais de 30 dias;
- envio de notificações para clientes públicos do QR.

## Evolução futura

A arquitetura deixa espaço para:

- Web Push usando os mesmos registros persistidos e destinatários;
- outbox durável para reduzir risco de perda de notificação em falha pós-commit;
- novos tipos de notificação;
- preferências por tipo de evento;
- política automática de retenção/arquivamento.

Essas evoluções não devem aumentar o escopo do MVP atual.
