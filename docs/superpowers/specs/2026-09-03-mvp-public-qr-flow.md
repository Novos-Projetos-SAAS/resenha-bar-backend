# MVP Public QR Ordering Flow Specification

## Objetivo

Entregar o fluxo público do estabelecimento sem autenticação administrativa: Home institucional → leitura de QR → validação da mesa → identificação do cliente → cardápio → carrinho → primeiro pedido transacional → comanda/mesa/cozinha → novos pedidos → meus pedidos → resumo da conta → solicitação de conta → encerramento da sessão após pagamento/cancelamento.

## Regras aprovadas

1. A Home não libera cardápio, carrinho ou pedido sem QR válido.
2. A Home oferece leitor pela câmera do navegador; Google Lens é alternativa.
3. Após o QR válido, mostrar uma tela intermediária confirmando a mesa.
4. Cliente informa o nome antes de entrar no cardápio.
5. Informar nome/criar sessão não cria comanda nem ocupa mesa.
6. A primeira comanda só nasce quando o primeiro pedido é confirmado; a mesa passa para Ocupada na mesma transação.
7. Se a mesa já tiver comanda aberta, o segundo dispositivo vê: “Esta Mesa [número] está no nome de [titular]. Vocês estão acompanhados?”
8. Se confirmar acompanhamento, informa o próprio nome, ganha sessão própria e reutiliza a mesma comanda. Se negar, pedidos ficam bloqueados e a interface orienta a chamar um funcionário.
9. Cada dispositivo possui sessão pública própria e persistida no navegador.
10. Cada pedido registra o participante/solicitante. A cozinha mostra Mesa + Solicitante + itens + quantidades + observações.
11. Cada participante vê somente os próprios pedidos/status. Todos podem ver apenas o valor total/status da comanda; itens dos demais não são detalhados no MVP.
12. O titular não possui poderes especiais no fluxo público do MVP.
13. Sessão antiga não pode ser reutilizada depois de pagamento/cancelamento. O usuário deve escanear o QR novamente.
14. Backend é autoridade de preço, disponibilidade, status da mesa, status da loja, comanda e sessão.
15. O primeiro pedido deve ser idempotente e transacional para impedir duplicação de comanda/pedido.
16. Uma mesa nunca pode ter duas comandas ativas.
17. Solicitar conta não paga nem libera mesa; apenas coloca a comanda em Aguardando Pagamento e a mesa em Fechando.
18. Pagamento/cancelamento encerra a comanda, libera a mesa e invalida sessões vinculadas.

## Arquitetura escolhida

Domínio público dedicado em `/api/publico`, separado das rotas administrativas. Novas estruturas persistidas para sessões, participantes e agrupamento de pedidos. O token de sessão é entregue ao navegador, mas somente o hash é persistido. A sessão guarda também um hash do QR vigente para que a regeneração do QR invalide sessões antigas.

### Endpoints

- `GET /api/publico/estabelecimento`
- `GET /api/publico/mesas/:qrToken`
- `POST /api/publico/sessoes`
- `GET /api/publico/sessoes/me`
- `GET /api/publico/cardapio`
- `POST /api/publico/pedidos`
- `GET /api/publico/pedidos/me`
- `GET /api/publico/comanda/resumo`
- `POST /api/publico/comanda/solicitar-conta`

### Frontend

- `/` — Home institucional + scanner QR.
- `/m/[token]` — confirmação da mesa/identificação/adesão à comanda existente.
- `/m/[token]/cardapio` — cardápio, carrinho, meus pedidos e resumo da conta.
- `/cardapio?token=...` — compatibilidade temporária redirecionando para `/m/[token]`.

## Modelo de dados

### `comanda_participantes`

- `id`
- `comanda_id`
- `nome`
- `titular`
- `ativo`
- timestamps

### `sessoes_publicas`

- `id`
- `token_hash`
- `qr_token_hash`
- `mesa_id`
- `comanda_id` nullable
- `participante_id` nullable
- `nome`
- `acompanhamento_confirmado`
- `expira_em`
- `revogado_em`
- timestamps

### `pedidos`

- `id`
- `comanda_id`
- `participante_id`
- `sessao_publica_id`
- `idempotency_key`
- timestamp

`itens_comanda` recebe `pedido_id` nullable para manter compatibilidade com pedidos internos existentes.

## Estados de cozinha

Preservar os valores existentes e ampliar para: `Pendente → Preparando → Pronto → Entregue`. No público, os rótulos podem ser apresentados como Confirmado, Em preparo, Pronto e Entregue.

## Segurança

- QR usa token imprevisível existente.
- Sessão usa token aleatório separado; banco armazena SHA-256.
- Todas as rotas após criação da sessão exigem `X-Session-Token`.
- Toda leitura/escrita valida sessão, mesa, QR vigente e comanda.
- Preços enviados pelo frontend nunca são utilizados para persistência.
- Idempotência impede repetição do mesmo pedido por duplo clique/retry.

## Fora do MVP

Login completo de cliente, convites entre participantes, divisão financeira por participante, Web Push, PWA avançada e controle granular do titular.