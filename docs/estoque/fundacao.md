# Estoque — etapa 1: fundação

Branch: feat/estoque-fundacao. A main permanece sem alterações até aprovação explícita.
As etapas dependentes devem partir desta branch (ou de sua sucessora aprovada), sem merge automático.

## Escopo entregue

- Migration 021: fornecedores, categorias, itens de estoque, embalagens, fichas técnicas, operações e movimentações.
- Serviço interno de movimentação em unidade base, com três casas decimais; UN exige quantidade inteira.
- Operações em transação PostgreSQL, saldos bloqueados por ordem de ID, histórico imutável, chave idempotente e hash do conteúdo.
- Origem, referência e fornecedor opcionais para compras; data efetiva distinta da data de registro.
- Cadastro inicial de permissões por seed 011; vinculação automática aos administradores.
- Testes unitários de validação e precisão.

## Contrato interno

`registrarMovimentacao(trx, entrada)` recebe a transação já aberta pelo fluxo de negócio.
`registrarOperacao(knex, entrada)` é um wrapper para operações independentes.
O saldo não deve ser alterado por CRUD de mercadorias. Itens começam em zero.
Não expor os tipos de venda diretamente em endpoints manuais. Identidade, chave e referências de vendas devem ser derivadas pelo servidor.
As chaves de idempotência precisam ter namespace por fluxo e ator/operação.
Use valores decimais como strings. Quantidade positiva é entrada; negativa é saída. Não misturar unidades de medida.

Exemplo de compra:

```js
await registrarOperacao(knex, {
    tipo: 'COMPRA',
    chave_idempotencia: 'compra:usuario:1:uuid-da-operacao',
    usuario_id: 1,
    fornecedor_id: 1,
    origem_tipo: 'NOTA_FISCAL',
    origem_referencia: '000123',
    ocorrido_em: '2026-11-29T10:00:00-03:00',
    itens: [{ item_estoque_id: 1, quantidade: '72' }]
});
```

## Validação local (banco isolado)

Configure DATABASE_URL ou as variáveis DB do knexfile para um PostgreSQL exclusivo de teste.
Não execute em produção nem no banco do sistema de comandas original.

```sh
npm ci
node --test src/modules/estoque/estoque.service.test.js
npx knex migrate:latest
npx knex seed:run --specific=011_add_permissoes_estoque.js
npm test
```

Para um banco totalmente novo, aplicar os dados iniciais necessários conforme o procedimento de bootstrap existente. Não reaplicar seeds legados indiscriminadamente em banco com dados.

## Próximas etapas

1. CRUD de fornecedores, consulta CNPJ, validação de documento e fallback/cache; avaliar OpenCNPJ, CNPJá, BrasilAPI e CNPJ.ws.
2. APIs administrativas e interface de mercadorias, entradas, saídas, histórico e ficha técnica; RBAC e validação.
3. Integração com pedidos admin/públicos, caminho legado e vendas rápidas; snapshots de consumo por linha de venda, estorno vinculado e sem devolução fictícia.
4. Inventário, relação adicional fornecedor/item, alertas, lista de compras.
5. Testes PostgreSQL reais de concorrência, idempotência, rollback e bloqueio de mutações; homologação frontend/backend.

Não existe endpoint de estoque nesta etapa. O tipo ESTORNO está reservado na migration; não é aceito pelo serviço até existir validação de saldo devolvível da operação original. Não foi realizada integração com vendas, nem alteração de frontend.
