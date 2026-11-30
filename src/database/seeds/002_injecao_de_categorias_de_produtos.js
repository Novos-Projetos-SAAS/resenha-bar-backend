/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> } 
 */
export async function seed(knex) {
  const categorias = [
    { 
      nome: 'Lanches', 
      descricao: 'Hambúrgueres artesanais, sanduíches e prensados' 
    },
    { 
      nome: 'Bebidas', 
      descricao: 'Refrigerantes, sucos naturais, águas e cervejas' 
    },
    { 
      nome: 'Porções', 
      descricao: 'Batata frita, anéis de cebola, frango a passarinho e calabresa' 
    },
    { 
      nome: 'Pizzas', 
      descricao: 'Pizzas salgadas e doces de diversos tamanhos' 
    },
    { 
      nome: 'Sobremesas', 
      descricao: 'Sorvetes, açaí, pudim e doces em geral' 
    },
    { 
      nome: 'Combos', 
      descricao: 'Combinações promocionais de lanche + bebida + porção' 
    },
    { 
      nome: 'Adicionais', 
      descricao: 'Ingredientes extras (bacon, cheddar, hambúrguer extra, molhos)' 
    }
  ];

  // Insere no banco. Se a categoria já existir, ele ignora e não quebra a execução.
  await knex('categorias_produtos')
    .insert(categorias)
    .onConflict('nome')
    .ignore();
}