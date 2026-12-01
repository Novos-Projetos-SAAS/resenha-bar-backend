# Homologação local — Resenha Bar

As branches de backend e frontend são feat/estoque-homologacao, derivadas de feat/estoque-reposicao. Não mesclar na main até autorização expressa. Os scripts abaixo não devem ser executados no banco original, remoto ou de produção.

## Preparação

1. Conferir alterações locais com git status e atualizar cada clone:
   git fetch origin
   git switch -c feat/estoque-homologacao --track origin/feat/estoque-homologacao
   Se a branch local já existir, usar git switch feat/estoque-homologacao e git pull --ff-only.
2. Node.js 22, npm, PostgreSQL local (recomendado 16 ou superior). Criar um banco vazio chamado resenha_bar_homologacao. Usar um usuário PostgreSQL que tenha acesso somente ao ambiente de teste, com permissão para criar schema.
3. npm ci em ambos os projetos.
4. Não copiar DATABASE_URL de produção, nem reutilizar JWT_SECRET antigo. As APIs administrativas e socket agora rejeitam segredo ausente ou chave padrão; HTTP consulta o usuário e o cargo atuais a cada requisição.

## PostgreSQL e testes automatizados

Exemplo PowerShell (substitua credenciais e não as comite):
```powershell
$env:ESTOQUE_TEST_DATABASE_URL = "postgresql://USUARIO:SENHA@127.0.0.1:5432/resenha_bar_homologacao"
node scripts/testar-estoque-postgres.mjs
```
O script exige host local e o nome fixo de banco. Cria schema aleatório e aplica as 25 migrations; verifica entradas, replay, rollback, concorrência, consumo original de comanda/venda, devoluções e alertas. Remove apenas o schema que criou ao finalizar. Se o processo for interrompido abruptamente, um schema estoque_teste_* pode permanecer. Não é um teste HTTP ponta a ponta: os helpers são exercitados diretamente.

Depois, para preparar um banco vazio para navegação:
```powershell
$env:HOMOLOGACAO_SENHA = "SUBSTITUA_POR_UMA_SENHA_DE_TESTE"
node scripts/preparar-estoque-homologacao.mjs
Remove-Item Env:HOMOLOGACAO_SENHA
```
Cria admin@resenha.test e operador@resenha.test, ambos com a senha informada, três mesas livres, produtos, fichas, fornecedores, embalagens e entrada inicial auditada. O operador só pode consultar estoque, histórico e fornecedores. Não rode este script se já houver tabelas da aplicação no schema public; ele rejeita banco preenchido. Não rode todas as seeds antigas em banco existente: há seeds que apagam dados.

### Backend .env (exclusivo de homologação, não versionar)
```dotenv
NODE_ENV=development
PORT=3333
HOST=127.0.0.1
DB_HOST=127.0.0.1
DB_PORT=5432
DB_USER=USUARIO_LOCAL
DB_PASSWORD=SENHA_LOCAL
DB_NAME=resenha_bar_homologacao
JWT_SECRET=SUBSTITUIR_POR_SEGREDO_ALEATORIO_EXCLUSIVO
JWT_EXPIRES_IN=8h
FRONTEND_URL=http://localhost:3000
ALLOWED_ORIGINS=http://localhost:3000
```
O knexfile dá prioridade a DATABASE_URL (SSL forçado); para PostgreSQL local remova essa variável do ambiente e do .env. Gere um segredo com node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))". Não publique o segredo. Resend pode exigir configuração para convites/recuperação de senha; não usar chave de produção para teste. Se iniciar com erro de dependência ou configuração, registrar a mensagem e corrigir antes de seguir.

```powershell
npm test
npm run dev
```

### Frontend
Arquivo .env.local:
```dotenv
BACKEND_URL=http://127.0.0.1:3333
```
```powershell
npm test
npm run build
npm run dev
```
Usar http://localhost:3000. Para testar QR no celular, configurar FRONTEND_URL para o IP LAN do computador, ALLOWED_ORIGINS correspondente, e acessar pelo mesmo host; não usar localhost do celular. A câmera exige contexto seguro (HTTPS ou localhost); começar pelo link do QR em vez do scanner se estiver em HTTP. Não abrir PostgreSQL à rede. O proxy Next encaminha /api e /socket.io ao backend.

## Roteiro de aceitação

| ID | Cenário | Resultado esperado |
|---|---|---|
| H01 | Login admin e operador | Admin tem estoque completo; operador apenas leitura; chamadas sem sessão e sem permissão rejeitadas |
| H02 | Fornecedor manual sem CNPJ, editar/inativar/reativar | Registro preservado e opção de inativo no histórico |
| H03 | CNPJ válido, inválido, duplicado, falha do provedor | Preenchimento conferível, fallback, cadastro manual |
| H04 | Mercadoria, categoria, código, unidade, mínimo/ideal | Saldo inicial zero; alteração direta de saldo/unidade rejeitada |
| H05 | Entrada de 3 caixas de 24 cervejas | Saldo 12 -> 84, delta +72, documento e autor corretos |
| H06 | Perda de 2 e ajuste justificado | Saldo 84 -> 82, histórico anterior/posterior e motivo |
| H07 | Repetir mesma chave após timeout | Uma operação somente; chave com payload diferente dá 409 |
| H08 | Abrir caixa e comanda, pedir 2 cervejas | Baixa 2; pagamento da comanda não dá nova baixa |
| H09 | Pedir combo de 6 e cerveja em mesmo lote | Baixa agregada 7; snapshots separados por item |
| H10 | Pedido QR em mesa livre, pagamento e sessão encerrada | Baixa no primeiro pedido, cardápio atualizado, sessão encerrada corretamente |
| H11 | Venda rápida Pix e pagamentos mistos | Financeiro e saldo confirmados juntos; replay não duplica |
| H12 | Disputar último saldo em duas vendas/pedidos | Uma confirmação, outra falha; nenhum saldo negativo ou lançamento parcial |
| H13 | Cancelar sem devolver e com devolver | Sem retorno fictício; devolução vinculada ao consumo original; repetir não repõe duas vezes |
| H14 | Alterar ficha após venda e devolver | Devolve quantidade antiga, não nova |
| H15 | Produto sem ficha | Continua vendendo sem baixa |
| H16 | Estoque esgotado | Some do catálogo disponível, API rejeita tentativa acima do saldo |
| H17 | Inventário: contar menor/maior/zero, salvar, finalizar | Ajuste histórico vinculado; zero é contagem; inventário encerrado imutável |
| H18 | Venda durante inventário, inclusive saldo que volta ao original | Exige revisão/recontagem; não sobrescreve saldo |
| H19 | Alerta baixo/esgotado e reposição | Após cron, um alerta pendente; resolve quando saldo > mínimo; lista calcula ideal menos saldo |
| H20 | Caixa, cozinha, mesas, pedidos e notificações originais | Sem regressões; reconexão e preferências funcionam |
| H21 | Responsividade e teclado | Formulários, filtros e tabelas utilizáveis em desktop/celular |
| H22 | Atualizar/invalidar cargo e usuário | Requisição seguinte usa identidade atual; novo handshake rejeita inativo |

Marcar cada cenário como PASSOU/FALHOU/BLOQUEADO, anotar URL, usuário, dados e mensagem de erro (sem segredos). Prioridade: integridade/segurança e regressões financeiras antes de ajustes visuais.

## Evidência desta revisão

Node.js 22.16.0 no ambiente de assistência: 12 testes unitários do backend (estoque.service.test.js e reposicao.utils.test.js) e 9 do frontend (estoque-cadastro, estoque-fichas, estoque-inventario, estoque-reposicao) passaram. Os 12 arquivos de código/teste copiados pelo conector foram conferidos com git hash-object contra seus blobs GitHub. Não equivale a npm test completo, build ou execução real da API. DNS para github.com não disponível no terminal; PostgreSQL não disponível. Scripts de integração e massa fictícia preparados, ainda não executados. Não houve deploy nem merge.
