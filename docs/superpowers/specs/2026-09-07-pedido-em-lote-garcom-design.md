# Design — Pedido em lote do garçom

Data: 2026-09-07
Status: self-review concluído; aguardando revisão do usuário
Branch alvo: `feature/mvp-public-qr-flow`

## 1. Objetivo

Padronizar o conceito de **Pedido** entre o fluxo público via QR e o fluxo administrativo do garçom. Cada envio deve gerar um único `pedido_id`, ao qual pertencem todos os itens enviados naquele momento.

A mudança prepara a base para a futura Central de Notificações, mas **não implementa notificações nesta etapa**.

## 2. Escopo

Esta etapa inclui:

- transformar o lançamento administrativo atual, hoje item a item, em um fluxo de rascunho/carrinho;
- permitir vários itens antes do envio;
- criar um único pedido com N itens em uma única operação;
- usar o mesmo conceito central de Pedido para cliente QR e garçom;
- garantir atomicidade e idempotência;
- persistir o rascunho do garçom apenas no navegador e isolado por usuário/comanda;
- manter os eventos de tempo real existentes após a confirmação do pedido.

Fora de escopo desta etapa:

- Central de Notificações;
- Web Push;
- rascunho compartilhado entre dispositivos ou funcionários;
- alteração do fluxo de pagamento/caixa;
- criação de nova tela exclusiva para carrinho.

## 3. Arquitetura escolhida

O backend passa a tratar **Pedido** como conceito central do domínio.

Cliente QR e Garçom devem convergir para uma mesma regra de aplicação responsável por:

1. validar comanda e contexto;
2. validar todos os itens;
3. buscar preços atuais no banco;
4. validar idempotência;
5. criar um registro em `pedidos`;
6. criar N registros em `itens_comanda` ligados ao mesmo `pedido_id`;
7. recalcular o total da comanda;
8. confirmar a transação;
9. emitir eventos de tempo real somente depois do commit.

A lógica atualmente presente no fluxo público deve ser extraída/generalizada quando isso reduzir duplicação. As rotas públicas existentes não precisam mudar de contrato externo nesta etapa.

## 4. Regra de agrupamento

Cada clique confirmado em **Enviar pedido** representa um novo pedido.

Exemplo:

- 12:00 — garçom envia 1 hambúrguer → `pedido_id = 101`;
- 12:40 — mesma mesa pede 2 refrigerantes e 1 porção → `pedido_id = 102`.

Itens de envios diferentes nunca devem ser anexados ao pedido anterior.

## 5. Modelo de dados

`pedidos` é o agrupador oficial do envio.

Cada item salvo em `itens_comanda` deve possuir `pedido_id` apontando para o pedido criado naquele envio.

Para pedidos administrativos, `pedidos` deve suportar:

- `comanda_id`;
- `usuario_id` nullable, FK para `usuarios`, preenchido no fluxo administrativo;
- `sessao_publica_id` e `participante_id` nulos no fluxo administrativo e preservados no fluxo público;
- `idempotency_key`;
- `request_hash` nullable para validar que uma chave não seja reutilizada com conteúdo diferente;
- timestamps seguindo o padrão atual do projeto.

Não é necessário criar uma nova coluna `origem` em `pedidos`: a origem do ator é determinada por `usuario_id` versus `sessao_publica_id`, enquanto os itens continuam usando `itens_comanda.origem` (`Garçom` ou `Cliente`).

Se `participante_id` ou outro campo atual impedir pedidos administrativos sem participante público, uma migration nova deve torná-lo compatível com os dois atores. Migrations históricas não devem ser reescritas.

### Unicidade de idempotência

- Fluxo público mantém a regra atual baseada em `sessao_publica_id + idempotency_key`.
- Fluxo administrativo deve possuir unicidade para `usuario_id + idempotency_key` quando `usuario_id` não for nulo.

Assim, dois usuários podem usar chaves iguais sem colisão, mas o mesmo usuário não consegue criar dois pedidos com a mesma chave.

## 6. Contrato do envio administrativo

Nova rota administrativa:

`POST /api/pedidos/admin`

Proteções:

- autenticação administrativa atual;
- permissão existente `itens_comanda.adicionar`.

Body:

```json
{
  "comanda_id": 123,
  "idempotency_key": "<uuid-ou-chave-equivalente>",
  "itens": [
    {
      "produto_id": 10,
      "quantidade": 2,
      "observacao": "Sem cebola"
    }
  ]
}
```

O frontend **não envia preço como fonte de verdade** e não envia `usuario_id`.

O backend deriva `usuario_id` da sessão autenticada e busca o preço atual de cada produto no momento do envio.

Validações obrigatórias:

- produto existente;
- produto ativo;
- categoria ativa, quando a regra atual exigir;
- preço válido e maior que zero;
- quantidade inteira e maior que zero;
- comanda existente e `Aberta`;
- lista de itens não vazia;
- observação dentro dos limites aceitos pelo sistema.

Primeira criação bem-sucedida: `201`.

Replay idempotente de um pedido já criado: `200`, retornando o mesmo `pedido_id` e indicando que o resultado foi reutilizado.

A resposta deve retornar ao menos:

- `pedido_id`;
- `repetido` booleano;
- itens efetivamente gravados;
- total calculado do pedido;
- valor total atualizado da comanda.

## 7. Atomicidade

O pedido deve ser criado em uma única transação de banco.

Se qualquer item falhar na validação, **nenhum pedido e nenhum item daquele envio são persistidos**.

Não é permitido salvar parcialmente os itens válidos.

Quando o erro estiver associado a itens específicos, a API deve retornar informação suficiente para identificar cada problema, preferencialmente com índice do item, `produto_id` e mensagem. O rascunho permanece no frontend.

## 8. Idempotência

Cada rascunho administrativo recebe uma `idempotency_key` única antes da primeira tentativa de envio.

A mesma chave deve ser reutilizada enquanto aquele rascunho estiver em retry.

O backend calcula um `request_hash` a partir do conteúdo normalizado relevante do pedido (`comanda_id` + itens normalizados). Se a mesma chave já existir:

- mesmo hash → retornar o pedido já criado, sem duplicar;
- hash diferente → responder `409`, pois uma chave idempotente não pode representar dois pedidos diferentes.

Isso protege contra o caso de a primeira requisição ter sido concluída no servidor, mas a resposta ter sido perdida no cliente.

O botão de envio deve permanecer desabilitado enquanto a requisição estiver pendente, mas isso é apenas proteção de UX; a garantia definitiva contra duplicidade pertence ao backend.

A chave só é descartada após sucesso confirmado pelo frontend.

## 9. Rascunho do garçom no frontend

O modal atual de adicionar produtos será reaproveitado e transformado em um rascunho/carrinho.

O garçom poderá:

- adicionar vários produtos;
- editar quantidade;
- editar observação;
- remover itens;
- revisar o conjunto antes do envio.

Regra de consolidação:

- mesmo `produto_id` + mesma observação normalizada → somar quantidade na mesma linha;
- mesmo produto + observação diferente → manter linhas separadas.

Normalização de observação para consolidação: trim nas extremidades; texto vazio vira `null`. Não deve haver comparação case-insensitive automática, para não alterar silenciosamente o conteúdo digitado.

O rodapé do modal deve mostrar:

- quantidade total de unidades;
- valor estimado com base nos dados atuais do frontend;
- botão **Enviar pedido**.

O valor exibido no rascunho é estimativo; o backend revalida preços no envio.

## 10. Persistência local do rascunho

O rascunho será salvo em `localStorage`, isolado por usuário autenticado e comanda. A chave lógica deve seguir um namespace equivalente a:

`lanchonete:pedido-rascunho:<usuarioId>:<comandaId>`

O conteúdo salvo deve incluir os itens e a `idempotency_key` atual.

Ele deve sobreviver a:

- fechamento do modal;
- mudança de rota dentro do mesmo navegador;
- recarregamento/F5.

Ao voltar à mesma comanda, o modal restaura o rascunho daquele usuário.

Outro usuário no mesmo navegador não deve carregar o rascunho alheio, e outro dispositivo não compartilha esse estado.

O rascunho deve ser apagado automaticamente quando a comanda não estiver mais `Aberta`, incluindo pagamento, cancelamento ou outra transição que impeça novos pedidos.

Em erro de validação ou timeout, o rascunho permanece.

Em sucesso confirmado, o rascunho e sua `idempotency_key` são apagados.

## 11. Concorrência e preço

O backend é a fonte de verdade.

Se o preço mudar enquanto o rascunho estiver salvo, vale o preço atual no momento do envio.

Se um produto ficar inativo ou inválido antes do envio, o pedido inteiro deve ser rejeitado e o frontend deve informar o problema sem apagar o rascunho.

Dois rascunhos diferentes, cada um com sua própria chave de idempotência, representam dois pedidos independentes.

A comanda deve ser lida/bloqueada dentro da transação antes da gravação para impedir que um pedido seja inserido depois de uma transição concorrente que a torne indisponível.

## 12. Tempo real

Eventos de tempo real relacionados ao pedido/comanda/cozinha devem ser emitidos apenas após o commit bem-sucedido da transação.

Falha de Socket.IO não deve desfazer nem impedir o pedido já persistido.

O comportamento existente de atualização de comanda e cozinha deve continuar funcionando, agora com o lote inteiro associado ao mesmo `pedido_id`.

Para o evento de novo pedido da cozinha, o payload deve representar o pedido/lote ou provocar uma recarga da fila; não deve gerar uma sequência de eventos operacionais independentes que faça o mesmo lote parecer vários pedidos.

## 13. Compatibilidade com o fluxo público

O fluxo público via QR já trabalha com `pedidos`, `pedido_id` nos itens e idempotência por sessão pública.

A implementação deve extrair/generalizar criação, validação de produtos, persistência dos itens, cálculo de totais e idempotência quando isso puder ser compartilhado sem misturar responsabilidades de autenticação.

Diferenças específicas permanecem nas bordas:

- público: sessão pública + participante + origem `Cliente`;
- administrativo: usuário autenticado + permissão + origem `Garçom`.

A consulta/formatação de pedidos deve suportar os dois tipos de ator. Não pode depender de `INNER JOIN` obrigatório com `comanda_participantes` para pedidos administrativos.

## 14. Segurança e autorização

O endpoint `POST /api/pedidos/admin` deve usar a autenticação atual e `itens_comanda.adicionar`.

O backend deriva o usuário autenticado do contexto da requisição; o frontend não escolhe `usuario_id`.

`comanda_id`, produtos, preços, permissões e estado da comanda são validados no servidor.

Dados do `localStorage` são apenas rascunho de interface e nunca são considerados confiáveis pelo backend.

## 15. Tratamento de falhas

Casos esperados:

- comanda fechada → rejeitar lote inteiro;
- produto inexistente/inativo → rejeitar lote inteiro;
- quantidade inválida → rejeitar lote inteiro;
- preço inválido → rejeitar lote inteiro;
- chave repetida + mesmo hash → retornar resultado idempotente;
- chave repetida + hash diferente → `409`;
- timeout no cliente → manter rascunho e chave para retry;
- falha de Socket.IO após commit → manter pedido persistido e registrar a falha conforme padrão do projeto.

## 16. Testes obrigatórios

### Backend

- cria pedido com múltiplos itens e um único `pedido_id`;
- todos os itens recebem o mesmo `pedido_id`;
- novo envio posterior cria novo `pedido_id`;
- grava `usuario_id` do autenticado, não do body;
- itens administrativos usam origem `Garçom`;
- usa preço atual do banco;
- rejeita produto inativo;
- rejeita quantidade inválida;
- rejeita comanda não aberta;
- garante rollback total se qualquer item falhar;
- retry com mesma chave e mesmo hash não duplica pedido;
- mesma chave com payload diferente retorna `409`;
- chaves diferentes criam pedidos diferentes;
- usuários diferentes não colidem pela mesma chave;
- eventos só são emitidos depois do commit;
- consultas de pedido funcionam sem participante público no pedido administrativo;
- fluxo público existente continua passando nos testes.

### Frontend

- adiciona vários itens ao rascunho;
- soma quantidade quando produto e observação normalizada são iguais;
- mantém linhas separadas quando observação difere;
- edita quantidade e observação;
- remove item;
- restaura rascunho após F5;
- isola rascunho por usuário + comanda;
- mantém rascunho em erro/timeout;
- limpa rascunho somente após sucesso confirmado;
- apaga rascunho quando a comanda deixa de estar aberta;
- reutiliza a mesma `idempotency_key` durante retry;
- bloqueia múltiplos cliques durante envio.

## 17. Critérios de aceite

A etapa é considerada pronta para teste manual quando:

1. o garçom consegue montar vários itens no modal sem gravar nada antes de enviar;
2. um único envio cria um único pedido com todos os itens vinculados;
3. falha de qualquer item impede persistência parcial;
4. retry não duplica pedido;
5. F5 não perde o rascunho;
6. outro usuário no mesmo navegador não recebe aquele rascunho;
7. sucesso limpa o rascunho;
8. novo envio na mesma comanda gera outro pedido;
9. cozinha e detalhes da comanda continuam atualizando em tempo real;
10. o fluxo público continua funcional e compatível.

## 18. Relação com a Central de Notificações

A Central de Notificações será uma etapa posterior.

Esta etapa cria a base necessária para que eventos como **Novo pedido** e **Pedido pronto** sejam gerados por `pedido_id`, evitando uma notificação por item.

Nenhuma tabela, endpoint ou UI de notificações deve ser criada neste trabalho.
