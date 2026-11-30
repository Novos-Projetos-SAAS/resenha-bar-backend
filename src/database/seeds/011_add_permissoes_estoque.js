export async function seed(knex) {
    const permissoes = [
        ['estoque.listar', 'Consultar mercadorias e saldos'],
        ['estoque.configurar', 'Cadastrar e configurar mercadorias, embalagens e fichas técnicas'],
        ['estoque.entrada', 'Registrar entradas de mercadorias'],
        ['estoque.saida', 'Registrar saídas manuais'],
        ['estoque.ajustar', 'Ajustar estoque mediante justificativa'],
        ['estoque.historico', 'Consultar histórico de movimentações'],
        ['estoque.inventario', 'Realizar inventários'],
        ['estoque.estornar', 'Registrar devoluções e compensações'],
        ['fornecedores.listar', 'Consultar fornecedores'],
        ['fornecedores.gerenciar', 'Cadastrar e editar fornecedores'],
        ['fornecedores.consultar_cnpj', 'Consultar dados cadastrais de CNPJ']
    ].map(([nome, descricao]) => ({ nome, descricao }));
    await knex.transaction(async trx => {
        await trx('permissoes').insert(permissoes).onConflict('nome').ignore();
        const admins = await trx('usuarios as u').join('cargos as c', 'u.cargo_id', 'c.id')
            .whereNull('u.deletado_em').where('u.ativo', true)
            .where(q => q.where('c.id', 1).orWhereRaw('LOWER(c.nome) IN (?, ?)', ['admin', 'administrador']))
            .select('u.id');
        const catalogo = await trx('permissoes').whereIn('nome', permissoes.map(p => p.nome)).select('id');
        const vinculos = admins.flatMap(u => catalogo.map(p => ({ usuario_id: u.id, permissao_id: p.id })));
        if (vinculos.length) await trx('permissoes_usuarios').insert(vinculos).onConflict(['usuario_id', 'permissao_id']).ignore();
    });
}
