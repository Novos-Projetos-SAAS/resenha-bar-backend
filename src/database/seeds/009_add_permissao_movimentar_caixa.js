/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> } 
 */
import chalk from 'chalk';
import logSymbols from 'log-symbols';

export async function seed(knex) {
    const nomePermissao = 'caixas.movimentar';

    // 1. Cria a permissão específica de movimentação de caixa (caso não exista)
    let permissao = await knex('permissoes').where({ nome: nomePermissao }).first();

    if (!permissao) {
        await knex('permissoes').insert({
            nome: nomePermissao,
            descricao: 'Permite registrar sangrias e suprimentos no caixa'
        });
        console.log(`\n${logSymbols.success} ${chalk.green(`Permissão '${nomePermissao}' criada com sucesso!`)}`);
    } else {
        console.log(`\n${logSymbols.info} ${chalk.cyan(`A permissão '${nomePermissao}' já existia no banco.`)}`);
    }

    // 2. Busca o ID do cargo dinamicamente pelo nome
    // Utiliza LOWER() para ignorar diferenças entre "Admin", "admin" ou "ADMIN"
    const cargoAdmin = await knex('cargos')
        .whereRaw('LOWER(nome) = ?', ['admin'])
        .orWhereRaw('LOWER(nome) = ?', ['administrador'])
        .first();

    if (!cargoAdmin) {
        console.log(`${logSymbols.error} ${chalk.red('Falha: Cargo de Administrador não encontrado.')}`);
        console.log(chalk.gray('Certifique-se de que o cargo "admin" existe na tabela "cargos" antes de rodar este seed.\n'));
        return;
    }

    // 3. Busca os usuários administradores usando o ID dinâmico encontrado
    const admins = await knex('usuarios')
        .where({
            cargo_id: cargoAdmin.id, 
            deletado_em: null
        });

    // 4. Busca todas as permissões do sistema (incluindo a que acabamos de criar)
    const permissoes = await knex('permissoes').select('id');

    if (admins.length === 0) {
        console.log(`${logSymbols.warning} ${chalk.yellow(`Nenhum usuário com o cargo '${cargoAdmin.nome}' encontrado no banco.`)}`);
        console.log(chalk.gray('Crie um usuário admin primeiro para vincular as permissões.\n'));
        return;
    }

    if (permissoes.length === 0) {
        console.log(`${logSymbols.warning} ${chalk.yellow('O catálogo de permissões está vazio.')}`);
        return;
    }

    const vinculosParaInserir = [];

    // 5. Monta o array de vínculos apenas com o que está faltando
    for (const admin of admins) {
        const permissoesAtuais = await knex('permissoes_usuarios')
            .where({ usuario_id: admin.id })
            .select('permissao_id');

        const permissoesAtuaisIds = permissoesAtuais.map(item => item.permissao_id);

        const novasPermissoes = permissoes
            .filter(p => !permissoesAtuaisIds.includes(p.id))
            .map(p => ({
                usuario_id: admin.id,
                permissao_id: p.id
            }));

        vinculosParaInserir.push(...novasPermissoes);
    }

    // 6. Insere os vínculos no banco
    if (vinculosParaInserir.length > 0) {
        await knex('permissoes_usuarios').insert(vinculosParaInserir);
        console.log(`${logSymbols.success} ${chalk.green.bold('VÍNCULO DE ADMIN CONCLUÍDO')}`);
        console.log(`${logSymbols.info} ${chalk.cyan(`Foram adicionados ${vinculosParaInserir.length} novos vínculos de permissão ao(s) admin(s).`)}\n`);
    } else {
        console.log(`${logSymbols.success} ${chalk.green('Todos os admins já possuem acesso total ao sistema. Nenhuma alteração necessária.')}\n`);
    }
}