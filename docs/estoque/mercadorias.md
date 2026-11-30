# Estoque — etapa 3: mercadorias e categorias

Backend e frontend: feat/estoque-mercadorias, derivados de feat/estoque-fornecedores.
Nenhum merge automático para main.

## API administrativa

Autenticação obrigatória; leitura com estoque.listar e escrita com estoque.configurar.
- GET /api/estoque/resumo — total de mercadorias ativas, adequadas, baixas e esgotadas.
- GET /api/estoque/opcoes — categorias e fornecedores (ID, nome e situação).
- GET /api/estoque/itens?termo=&ativo=true&situacao=BAIXO&categoria_id=1&pagina=1&limite=10
- GET /api/estoque/itens/:id
- POST /api/estoque/itens
- PATCH /api/estoque/itens/:id
- PATCH /api/estoque/itens/:id/status — { ativo: boolean }
- POST /api/estoque/categorias — { nome }
- PATCH /api/estoque/categorias/:id — { nome }
- PATCH /api/estoque/categorias/:id/status — { ativo: boolean }

Resposta: { status: 'success', data: ... }. Lista contém itens e paginacao.
Exemplo de cadastro:

```json
{
  "nome": "Cerveja 600 ml",
  "unidade": "UN",
  "categoria_id": 1,
  "fornecedor_preferencial_id": 1,
  "codigo": "CERV-600",
  "estoque_minimo": "24",
  "estoque_ideal": "72",
  "custo_unitario": "6.7500"
}
```

## Regras

- Item inicia com saldo zero. Não é possível enviar saldo ou status pelo CRUD.
- Unidade imutável após criação: UN, KG, G, L, ML. Unidade UN inteira; demais até três casas decimais.
- Custo opcional por unidade base, até quatro casas decimais; não representa custo médio automático.
- Ideal opcional e nunca inferior ao mínimo.
- Saldo zero = ESGOTADO; saldo positivo até o mínimo inclusive = BAIXO; acima do mínimo = ADEQUADO.
- Código e código de barras opcionais e únicos. Categoria e fornecedor preferencial opcionais.
- Novos vínculos somente com registros ativos. Vínculo histórico pode ser mantido.
- Inativar mercadoria somente quando saldo zero e sem fichas técnicas vinculadas.
- Inativar categoria somente quando não existir mercadoria ativa associada.
- Nenhuma exclusão física; ações de cadastro e status auditadas.
- Operações de ficha técnica futuras devem bloquear o item de estoque antes de validar/alterar vínculos, para manter a regra de inativação sob concorrência.

## Frontend
/admin/estoque, menu Estoque, cards de situação com filtro, busca/paginação, cadastro de mercadoria, gerenciamento de categorias e fornecedor preferencial.
A tela não oferece movimentações ainda. A entrada inicial será implementada na etapa 4.
Opções de fornecedor exibem apenas ID, nome e situação para usuários autorizados a consultar estoque.

## Homologação pendente
Usar banco exclusivo do Resenha Bar e aplicar migration 021/seed 011 já existentes na branch ancestral. Nenhuma migration nova nesta etapa.
- Backend: node --test src/modules/estoque/mercadorias.validation.test.js; npm test.
- Frontend: node --test src/lib/estoque-cadastro.test.mjs; npm test; npm run build.
- Testar CRUD, permissões, códigos duplicados, categoria inativa, fornecedor inativo, quantidades fracionárias, bloqueio de alteração direta de saldo e unidade, filtros e paginação.
- Testar inativação com saldo positivo ou ficha vinculada após integração dessas funcionalidades.
- Confirmar interface e acesso móvel com a API real.

Não foram executados testes, migrations ou builds nesta etapa.
