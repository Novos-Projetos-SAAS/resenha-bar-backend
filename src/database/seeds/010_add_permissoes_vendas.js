import chalk from 'chalk';
import logSymbols from 'log-symbols';

export async function seed(knex) {
    const permissoesVendas = [
        { nome: 'vendas.criar', descricao: 'Realizar vendas rápidas no caixa' },
        { nome: 'vendas.listar', descricao: 'Listar o histórico de vendas rápidas' },
        { nome: 'vendas.visualizar', descricao: 'Visualizar os detalhes de uma venda rápida' },
        { nome: 'vendas.cancelar', descricao: 'Cancelar venda rápida e registrar estorno' }
    ];

    for (const permissao of permissoesVendas) {
        const existente = await knex('permissoes').where({ nome: permissao.nome }).first();
        if (!existente) await knex('permissoes').insert(permissao);
    }

    const cargoAdmin = await knex('cargos').whereRaw('LOWER(nome) = ?', ['admin']).orWhereRaw('LOWER(nome) = ?', ['administrador']).first();
    if (!cargoAdmin) {
        console.log(`${logSymbols.warning} ${chalk.yellow('Permissões de vendas criadas, mas nenhum cargo Admin/Administrador foi encontrado para vínculo automático.')}`);
        return;
    }

    const admins = await knex('usuarios').where({ cargo_id: cargoAdmin.id, deletado_em: null });
    const permissoes = await knex('permissoes').whereIn('nome', permissoesVendas.map(item => item.nome)).select('id');
    const vinculos = [];

    for (const admin of admins) {
        const atuais = await knex('permissoes_usuarios').where({ usuario_id: admin.id }).whereIn('permissao_id', permissoes.map(item => item.id)).select('permissao_id');
        const idsAtuais = new Set(atuais.map(item => item.permissao_id));
        for (const permissao of permissoes) if (!idsAtuais.has(permissao.id)) vinculos.push({ usuario_id: admin.id, permissao_id: permissao.id });
    }

    if (vinculos.length) await knex('permissoes_usuarios').insert(vinculos);
    console.log(`${logSymbols.success} ${chalk.green('Permissões de Venda Rápida configuradas com sucesso.')}`);
}
