/**
 * @param { import("knex").Knex } knex
 * @returns { Promise } 
 */
export async function seed(knex) {
  const categoriasExtras = [
    { 
      nome: 'Espetinhos', 
      descricao: 'Espetos variados de carne, frango, porco, medalhão e queijo na brasa' 
    },
    { 
      nome: 'Refeições e Jantinhas', 
      descricao: 'Pratos montados, jantinhas tradicionais com arroz, mandioca e tropeiro' 
    },
    { 
      nome: 'Salgados e Pastéis', 
      descricao: 'Coxinhas, pastéis, kibe e empadas (fritos na hora ou assados)' 
    },
    { 
      nome: 'Caldos', 
      descricao: 'Caldos quentes de feijão, mandioca, pinto e costela acompanhados de torrada' 
    }
  ];

  // Insere no banco ignorando duplicatas
  await knex('categorias_produtos')
    .insert(categoriasExtras)
    .onConflict('nome')
    .ignore();
}