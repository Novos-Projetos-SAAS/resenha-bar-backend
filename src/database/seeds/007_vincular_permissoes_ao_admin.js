/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> } 
 */
import chalk from 'chalk';
import logSymbols from 'log-symbols';

export async function seed(knex) {
    
    // 1. Busca o ID do cargo dinamicamente pelo nome
    // Utiliza LOWER() para ignorar diferenças entre "Admin", "admin" ou "ADMIN"
    const cargoAdmin = await knex('cargos')
        .whereRaw('LOWER(nome) = ?', ['admin'])
        .orWhereRaw('LOWER(nome) = ?', ['administrador'])
        .first();

    if (!cargoAdmin) {
        console.log(`\n${logSymbols.error} ${chalk.red('Falha: Cargo de Administrador não encontrado.')}`);
        console.log(chalk.gray('Certifique-se de que o cargo "admin" existe na tabela "cargos" antes de rodar este seed.\n'));
        return;
    }

    // 2. Busca os usuários administradores usando o ID dinâmico encontrado
    const admins = await knex('usuarios')
        .where({
            cargo_id: cargoAdmin.id, 
            deletado_em: null
        });

    // 3. Busca todas as permissões do sistema
    const permissoes = await knex('permissoes').select('id');

    if (admins.length === 0) {
        console.log(`\n${logSymbols.warning} ${chalk.yellow(`Nenhum usuário com o cargo '${cargoAdmin.nome}' encontrado no banco.`)}`);
        console.log(chalk.gray('Crie um usuário admin primeiro para vincular as permissões.\n'));
        return;
    }

    if (permissoes.length === 0) {
        console.log(`\n${logSymbols.warning} ${chalk.yellow('O catálogo de permissões está vazio.')}`);
        console.log(chalk.gray('Rode o seed de permissões primeiro antes de vincular ao admin.\n'));
        return;
    }

    const vinculosParaInserir = [];

    // 4. Monta o array de vínculos apenas com o que está faltando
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

    // 5. Insere os vínculos no banco
    if (vinculosParaInserir.length > 0) {
        await knex('permissoes_usuarios').insert(vinculosParaInserir);
        console.log(`\n${logSymbols.success} ${chalk.green.bold('VÍNCULO DE ADMIN CONCLUÍDO')}`);
        console.log(`${logSymbols.info} ${chalk.cyan(`Foram adicionados ${vinculosParaInserir.length} novos vínculos de permissão ao(s) admin(s).`)}\n`);
    } else {
        console.log(`\n${logSymbols.success} ${chalk.green('Todos os admins já possuem acesso total ao sistema. Nenhuma alteração necessária.')}\n`);
    }
};