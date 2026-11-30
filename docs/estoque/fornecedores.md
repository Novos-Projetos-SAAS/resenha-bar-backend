# Fornecedores — etapa 2

Backend: feat/estoque-fornecedores, derivada de feat/estoque-fundacao.
Frontend: feat/estoque-fornecedores, derivada de main.
Não mesclar na main sem autorização.

## API
Todas as rotas exigem autenticação e permissão específica.
- GET /api/fornecedores?termo=&ativo=true&pagina=1&limite=10
- GET /api/fornecedores/:id
- POST /api/fornecedores
- PATCH /api/fornecedores/:id
- PATCH /api/fornecedores/:id/status { ativo: boolean }
- GET /api/fornecedores/cnpj/:cnpj (documento sem máscara)

Nome obrigatório; CNPJ opcional e único quando informado. Não há exclusão física.
A consulta de CNPJ não cria registro; o operador deve conferir e salvar.
A edição não altera status; usar a rota específica.
O endereço informado em uma atualização substitui o endereço completo anterior.

## Consulta externa
Ordem: OpenCNPJ (kitana.opencnpj.com), CNPJá (open.cnpja.com), BrasilAPI, CNPJ.ws.
Timeout de 2,5 segundos por provedor, cache em memória de 24h até 500 registros, deduplicação concorrente e suspensão temporária após HTTP 429.
O cache é local ao processo e é reiniciado com o serviço; não é compartilhado entre réplicas.
O serviço valida CNPJ numérico e alfanumérico (módulo 11 / ASCII menos 48).
A disponibilidade externa para CNPJ alfanumérico deve ser verificada na homologação; não foi confirmada em chamadas reais.
Não importa QSA nem informações desnecessárias de sócios.
Não é uma comprovação oficial de regularidade fiscal.

Referências:
- https://www.opencnpj.com/api
- https://cnpja.com/api/open
- https://brasilapi.com.br/docs
- https://docs.cnpj.ws/
- https://www.gov.br/receitafederal/pt-br/centrais-de-conteudo/publicacoes/documentos-tecnicos/cnpj

## Homologação pendente
Usar banco exclusivo, migration 021 e seed 011; testar os dois branches juntos.
- node --test src/modules/fornecedores/cnpj.service.test.js
- npm test
- Frontend: npm ci, npm run build, npm test (conforme scripts existentes).
- CRUD com CNPJ, sem CNPJ, duplicidade, busca, paginação, inativação e reativação.
- Permissões para listar, gerenciar e consultar; sessão inválida.
- Consulta real, fallback e falha total com cadastro manual.
- Fluxo responsivo e preservação dos campos preenchidos manualmente.

Nenhum teste real, deploy ou migration foi executado nesta etapa.
