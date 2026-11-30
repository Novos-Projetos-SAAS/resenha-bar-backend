/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> } 
 */
export async function seed(knex) {
  const produtos = [
    // --- ESPETINHOS (Categoria ID 9) ---
    { nome: 'Carne', descricao: 'Bovino padronizado', preco: 0, categoria_produtos_id: 9 },
    { nome: 'Frango', descricao: 'Cubos de peito de frango', preco: 0, categoria_produtos_id: 9 },
    { nome: 'Linguiça', descricao: 'Linguiça toscana tradicional', preco: 0, categoria_produtos_id: 9 },
    { nome: 'Kafta', descricao: 'Carne moída temperada', preco: 0, categoria_produtos_id: 9 },
    { nome: 'Kafta com Queijo', descricao: 'Kafta recheada com queijo', preco: 0, categoria_produtos_id: 9 },
    { nome: 'Medalhão', descricao: 'Frango enrolado no bacon', preco: 0, categoria_produtos_id: 9 },
    
    // Sugestões Extras
    { nome: 'Coração', descricao: 'Coraçãozinho de frango temperado', preco: 0, categoria_produtos_id: 9 },
    { nome: 'Queijo Coalho', descricao: 'Queijo coalho tostado na brasa', preco: 0, categoria_produtos_id: 9 },
    { nome: 'Pão de Alho', descricao: 'Pão de alho cremoso tradicional', preco: 0, categoria_produtos_id: 9 },
    { nome: 'Panceta', descricao: 'Barriga de porco crocante', preco: 0, categoria_produtos_id: 9 },
    { nome: 'Cupim', descricao: 'Cupim macio assado lentamente', preco: 0, categoria_produtos_id: 9 },
    { nome: 'Tulipa', descricao: 'Meio da asa de frango', preco: 0, categoria_produtos_id: 9 },

    // --- BEBIDAS LATA 350ml (Categoria ID 2) ---
    { nome: 'Coca-Cola Lata 350ml', descricao: 'Refrigerante lata', preco: 0, categoria_produtos_id: 2 },
    { nome: 'Guaraná Antarctica Lata 350ml', descricao: 'Refrigerante lata', preco: 0, categoria_produtos_id: 2 },
    { nome: 'Sprite Lata 350ml', descricao: 'Refrigerante lata', preco: 0, categoria_produtos_id: 2 },
    
    // --- BEBIDAS GARRAFA (Categoria ID 2) ---
    { nome: 'Água Mineral sem Gás 500ml', descricao: 'Garrafa pet', preco: 0, categoria_produtos_id: 2 },
    { nome: 'Água Mineral com Gás 500ml', descricao: 'Garrafa pet', preco: 0, categoria_produtos_id: 2 },
    { nome: 'Coca-Cola 2L', descricao: 'Refrigerante garrafa pet 2 litros', preco: 0, categoria_produtos_id: 2 },
    { nome: 'Guaraná Antarctica 2L', descricao: 'Refrigerante garrafa pet 2 litros', preco: 0, categoria_produtos_id: 2 },

    // --- BEBIDAS LONG NECK (Categoria ID 2) ---
    { nome: 'Heineken Long Neck', descricao: 'Cerveja 330ml', preco: 0, categoria_produtos_id: 2 },
    { nome: 'Stella Artois Long Neck', descricao: 'Cerveja 330ml', preco: 0, categoria_produtos_id: 2 },
    { nome: 'Budweiser Long Neck', descricao: 'Cerveja 330ml', preco: 0, categoria_produtos_id: 2 },
    { nome: 'Corona Long Neck', descricao: 'Cerveja 330ml', preco: 0, categoria_produtos_id: 2 }
  ];

  // Verificação manual: Insere apenas se o produto ainda não existir no banco
  for (const produto of produtos) {
    const produtoExiste = await knex('produtos')
      .where('nome', produto.nome)
      .first();

    if (!produtoExiste) {
      await knex('produtos').insert(produto);
    }
  }
}