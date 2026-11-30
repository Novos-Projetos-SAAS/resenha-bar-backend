import crypto from 'crypto';
import chalk from 'chalk';
import logSymbols from 'log-symbols';

// Faixa reservada para não interferir nas mesas reais do ambiente de desenvolvimento.
const NUMEROS_MESAS_TESTE = Array.from({ length: 24 }, (_, indice) => 901 + indice);

// Gera datas passadas para simular tempo de abertura e último pedido.
const minutosAtras = (minutos) => new Date(Date.now() - minutos * 60 * 1000);

/**
 * Remove somente os dados criados por este seed.
 * Itens precisam ser apagados antes das comandas por causa das chaves estrangeiras.
 */
async function limparDadosAnteriores(trx) {
    const mesas = await trx('mesas')
        .whereIn('numero', NUMEROS_MESAS_TESTE)
        .select('id');

    if (!mesas.length) return;

    const mesaIds = mesas.map(({ id }) => id);
    const comandas = await trx('comandas')
        .whereIn('mesa_id', mesaIds)
        .select('id');

    if (comandas.length) {
        const comandaIds = comandas.map(({ id }) => id);
        await trx('itens_comanda').whereIn('comanda_id', comandaIds).del();
        await trx('comandas').whereIn('id', comandaIds).del();
    }

    await trx('mesas').whereIn('id', mesaIds).del();
}

/**
 * Reaproveita um produto ativo existente ou cria categoria/produto mínimos
 * para que as comandas de teste possam receber itens válidos.
 */
async function garantirProdutoParaTeste(trx) {
    const produtoExistente = await trx('produtos')
        .whereNull('deletado_em')
        .where('ativo', true)
        .orderBy('id', 'asc')
        .first();

    if (produtoExistente) return produtoExistente;

    let categoria = await trx('categorias_produtos')
        .whereNull('deletado_em')
        .where('ativo', true)
        .orderBy('id', 'asc')
        .first();

    if (!categoria) {
        [categoria] = await trx('categorias_produtos')
            .insert({
                nome: 'Itens de Teste',
                descricao: 'Categoria criada automaticamente pelo seed de mesas.',
                ativo: true
            })
            .returning('*');
    }

    const [produto] = await trx('produtos')
        .insert({
            nome: 'Produto de Teste das Mesas',
            descricao: 'Produto criado automaticamente para compor comandas de teste.',
            preco: 12.5,
            ativo: true,
            categoria_produtos_id: categoria.id
        })
        .returning('*');

    return produto;
}

/** Cria uma mesa com datas e status configuráveis para cada cenário. */
async function criarMesa(trx, numero, dados = {}) {
    const [mesa] = await trx('mesas')
        .insert({
            numero,
            status: dados.status ?? 'Livre',
            qr_token: crypto.randomUUID(),
            criado_em: dados.criado_em ?? minutosAtras(180),
            atualizado_em: dados.atualizado_em ?? new Date(),
            deletado_em: dados.deletado_em ?? null
        })
        .returning('*');

    return mesa;
}

/**
 * Cria uma comanda aberta e um item com horário controlado.
 * O horário do item é usado pelo backend para calcular minutos_sem_pedido.
 */
async function criarComandaComPedido(trx, {
    mesa,
    produto,
    clienteNome,
    minutosDesdeAbertura,
    minutosDesdeUltimoPedido,
    quantidade = 1,
    precoUnitario = 12.5,
    statusPedido = 'Entregue'
}) {
    const aberturaEm = minutosAtras(minutosDesdeAbertura);
    const ultimoPedidoEm = minutosAtras(minutosDesdeUltimoPedido);
    const valorTotal = Number((quantidade * precoUnitario).toFixed(2));

    const [comanda] = await trx('comandas')
        .insert({
            mesa_id: mesa.id,
            cliente_nome: clienteNome,
            status: 'Aberta',
            valor_total: valorTotal,
            criado_em: aberturaEm,
            atualizado_em: ultimoPedidoEm
        })
        .returning('*');

    await trx('itens_comanda').insert({
        comanda_id: comanda.id,
        produto_id: produto.id,
        quantidade,
        preco_unitario: precoUnitario,
        observacao: 'Pedido criado pelo seed de mesas para teste da interface.',
        status_pedido: statusPedido,
        origem: 'Garçom',
        criado_em: ultimoPedidoEm,
        atualizado_em: ultimoPedidoEm
    });

    return comanda;
}

/**
 * Cria 24 mesas para testar a tela administrativa:
 * - 901 a 906: livres;
 * - 907 a 912: ocupadas com atividade recente;
 * - 913 a 918: ocupadas sem novos pedidos há 30 minutos ou mais;
 * - 919 a 924: inativas.
 *
 * O seed pode ser executado várias vezes. Ele remove somente os dados das
 * mesas de teste numeradas de 901 a 924 antes de recriá-los.
 *
 * @param { import('knex').Knex } knex
 * @returns { Promise<void> }
 */
export async function seed(knex) {
    const trx = await knex.transaction();

    try {
        await limparDadosAnteriores(trx);
        const produto = await garantirProdutoParaTeste(trx);

        // 6 mesas livres.
        for (let numero = 901; numero <= 906; numero += 1) {
            await criarMesa(trx, numero, {
                status: 'Livre',
                atualizado_em: minutosAtras(numero - 900)
            });
        }

        // 6 mesas ocupadas com pedidos recentes: permanecem laranja sem piscar.
        const ocupadasRecentes = [
            { numero: 907, cliente: 'Ana e Marcos', abertura: 35, ultimoPedido: 3, quantidade: 2, preco: 18.9 },
            { numero: 908, cliente: 'Família Oliveira', abertura: 28, ultimoPedido: 6, quantidade: 4, preco: 9.5 },
            { numero: 909, cliente: 'Carlos', abertura: 22, ultimoPedido: 9, quantidade: 1, preco: 24.0 },
            { numero: 910, cliente: 'Juliana e Pedro', abertura: 18, ultimoPedido: 12, quantidade: 3, preco: 7.5 },
            { numero: 911, cliente: 'Mesa do João', abertura: 14, ultimoPedido: 14, quantidade: 2, preco: 15.0 },
            { numero: 912, cliente: 'Beatriz', abertura: 8, ultimoPedido: 5, quantidade: 1, preco: 21.9 }
        ];

        for (const dados of ocupadasRecentes) {
            const mesa = await criarMesa(trx, dados.numero, {
                status: 'Ocupada',
                criado_em: minutosAtras(dados.abertura),
                atualizado_em: minutosAtras(dados.ultimoPedido)
            });

            await criarComandaComPedido(trx, {
                mesa,
                produto,
                clienteNome: dados.cliente,
                minutosDesdeAbertura: dados.abertura,
                minutosDesdeUltimoPedido: dados.ultimoPedido,
                quantidade: dados.quantidade,
                precoUnitario: dados.preco,
                statusPedido: dados.ultimoPedido <= 6 ? 'Pendente' : 'Entregue'
            });
        }

        // 5 mesas com último pedido antigo: devem pulsar em amarelo.
        const mesasEmAtencao = [
            { numero: 913, cliente: 'Roberto', abertura: 95, ultimoPedido: 31, quantidade: 2, preco: 19.0 },
            { numero: 914, cliente: 'Fernanda e Lucas', abertura: 110, ultimoPedido: 42, quantidade: 3, preco: 11.5 },
            { numero: 915, cliente: 'Turma da Empresa', abertura: 145, ultimoPedido: 58, quantidade: 6, preco: 13.0 },
            { numero: 916, cliente: 'Patrícia', abertura: 130, ultimoPedido: 75, quantidade: 2, preco: 17.5 },
            { numero: 917, cliente: 'Família Souza', abertura: 180, ultimoPedido: 120, quantidade: 5, preco: 16.0 }
        ];

        for (const dados of mesasEmAtencao) {
            const mesa = await criarMesa(trx, dados.numero, {
                status: 'Ocupada',
                criado_em: minutosAtras(dados.abertura),
                atualizado_em: minutosAtras(dados.ultimoPedido)
            });

            await criarComandaComPedido(trx, {
                mesa,
                produto,
                clienteNome: dados.cliente,
                minutosDesdeAbertura: dados.abertura,
                minutosDesdeUltimoPedido: dados.ultimoPedido,
                quantidade: dados.quantidade,
                precoUnitario: dados.preco,
                statusPedido: 'Entregue'
            });
        }

        // Mesa sem nenhum pedido desde a abertura: também deve pulsar em amarelo.
        const mesaSemPedidos = await criarMesa(trx, 918, {
            status: 'Ocupada',
            criado_em: minutosAtras(65),
            atualizado_em: minutosAtras(65)
        });

        await trx('comandas').insert({
            mesa_id: mesaSemPedidos.id,
            cliente_nome: 'Cliente aguardando atendimento',
            status: 'Aberta',
            valor_total: 0,
            criado_em: minutosAtras(65),
            atualizado_em: minutosAtras(65)
        });

        // 6 mesas inativas: devem aparecer em cinza escuro no filtro correspondente.
        for (let numero = 919; numero <= 924; numero += 1) {
            await criarMesa(trx, numero, {
                status: 'Livre',
                criado_em: minutosAtras(1440),
                atualizado_em: minutosAtras(240),
                deletado_em: minutosAtras(240)
            });
        }

        await trx.commit();

        console.log(`\n${logSymbols.success} ${chalk.green.bold('SEED DE MESAS PARA TESTES CONCLUÍDO')}`);
        console.log(chalk.gray('Mesas 901–906: livres'));
        console.log(chalk.yellow('Mesas 907–912: ocupadas com atividade recente'));
        console.log(chalk.yellowBright('Mesas 913–918: ocupadas e precisando de atenção')); // Cards amarelos pulsantes.
        console.log(chalk.gray('Mesas 919–924: inativas')); // Cards em cinza escuro.
        console.log(chalk.cyan('Total criado: 24 mesas de teste.\n'));
    } catch (error) {
        await trx.rollback();
        console.error(`\n${logSymbols.error} ${chalk.red('Erro ao executar o seed de mesas:')}`, error.message);
        throw error;
    }
}
