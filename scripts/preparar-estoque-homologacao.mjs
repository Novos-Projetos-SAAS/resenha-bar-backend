// Dados fictícios para homologação manual. Só aceita banco local vazio com nome fixo.
// A senha é fornecida pelo desenvolvedor; nunca é gravada no repositório.
import knex from 'knex';
import bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { seed as permissoes } from '../src/database/seeds/006_injecao_de_registro_na_tabela_permissoes.js';
import { seed as vincular } from '../src/database/seeds/007_vincular_permissoes_ao_admin.js';
import { seed as movimentarCaixa } from '../src/database/seeds/009_add_permissao_movimentar_caixa.js';
import { seed as vendas } from '../src/database/seeds/010_add_permissoes_vendas.js';
import { seed as estoque } from '../src/database/seeds/011_add_permissoes_estoque.js';
import { registrarMovimentacao } from '../src/modules/estoque/estoque.service.js';

const url=process.env.ESTOQUE_TEST_DATABASE_URL;
const senha=process.env.HOMOLOGACAO_SENHA;
if(!url||typeof senha!=='string'||senha.length<12||Buffer.byteLength(senha,'utf8')>72)throw new Error('Defina ESTOQUE_TEST_DATABASE_URL e HOMOLOGACAO_SENHA (mínimo 12 caracteres, máximo 72 bytes).');
const u=new URL(url);
if(!['postgres:','postgresql:'].includes(u.protocol)||!['localhost','127.0.0.1','[::1]'].includes(u.hostname)||u.pathname!=='/resenha_bar_homologacao'||u.search||u.hash)throw new Error('Somente banco PostgreSQL local resenha_bar_homologacao.');
const db=knex({client:'pg',connection:url,searchPath:['public'],migrations:{directory:fileURLToPath(new URL('../src/database/migrations/',import.meta.url)),schemaName:'public'}});
try{
    if((await db.raw('SELECT current_database() AS nome')).rows[0].nome!=='resenha_bar_homologacao')throw new Error('Banco incorreto.');
    // Não recriar nem sobrescrever ambiente populado.
    const tabelas=await db('information_schema.tables').where({table_schema:'public',table_type:'BASE TABLE'}).whereNotIn('table_name',['knex_migrations','knex_migrations_lock']).select('table_name');
    if(tabelas.length)throw new Error('Banco não vazio. Use um banco novo; nenhuma tabela será apagada.');
    await db.migrate.latest();
    const senha_hash=await bcrypt.hash(senha,12);
    await db.transaction(async trx=>{
        const [admin]=await trx('cargos').insert({nome:'Admin',descricao:'Administrador de homologação'}).returning('*');
        const [garcom]=await trx('cargos').insert({nome:'Garçom',descricao:'Operador de teste'}).returning('*');
        const [usuario]=await trx('usuarios').insert({nome:'Admin de teste',email:'admin@resenha.test',senha_hash,cargo_id:admin.id}).returning('*');
        const [operador]=await trx('usuarios').insert({nome:'Operador de teste',email:'operador@resenha.test',senha_hash,cargo_id:garcom.id}).returning('*');
        await permissoes(trx);await vincular(trx);await movimentarCaixa(trx);await vendas(trx);await estoque(trx);
        const permitidas=await trx('permissoes').whereIn('nome',['estoque.listar','estoque.historico','fornecedores.listar']).select('id');
        await trx('permissoes_usuarios').insert(permitidas.map(p=>({usuario_id:operador.id,permissao_id:p.id})));
        await trx('metodos_pagamento').insert(['Pix','Dinheiro','Cartão de Crédito','Cartão de Débito'].map(nome=>({nome})));
        await trx('status_loja').insert({id:1,esta_aberta:true,aberto_em:trx.fn.now()});
        await trx('dados_empresa').insert({id:1,nome:'Resenha Bar — homologação',razao_social:'Estabelecimento fictício',documento_tipo:'cnpj',documento:'00000000000000',contato:'00000000000',endereco:'Endereço fictício de teste',alterado_por:usuario.id});
        await trx('mesas').insert([1,2,3].map(numero=>({numero,qr_token:randomUUID(),status:'Livre'})));
        const [cat]=await trx('categorias_produtos').insert({nome:'Bebidas de teste'}).returning('*');
        const [catEstoque]=await trx('categorias_estoque').insert({nome:'Bebidas de teste'}).returning('*');
        const [fornecedor]=await trx('fornecedores').insert({nome:'Fornecedor fictício — homologação',cpf:'52998224725'}).returning('*');
        const [cerveja]=await trx('itens_estoque').insert({nome:'Cerveja 600 ml — teste',unidade:'UN',categoria_id:catEstoque.id,fornecedor_preferencial_id:fornecedor.id,estoque_minimo:'4',estoque_ideal:'24'}).returning('*');
        const [refri]=await trx('itens_estoque').insert({nome:'Refrigerante — teste',unidade:'UN',categoria_id:catEstoque.id,estoque_minimo:'3',estoque_ideal:'12'}).returning('*');
        const produtos=await trx('produtos').insert([{nome:'Cerveja teste',preco:'10.00'},{nome:'Combo 6 cervejas teste',preco:'55.00'},{nome:'Refrigerante teste',preco:'6.00'},{nome:'Serviço sem estoque teste',preco:'5.00'}].map(p=>({...p,categoria_produtos_id:cat.id}))).returning('*');
        await trx('produtos_estoque').insert([{produto_id:produtos[0].id,item_estoque_id:cerveja.id,quantidade:'1'},{produto_id:produtos[1].id,item_estoque_id:cerveja.id,quantidade:'6'},{produto_id:produtos[2].id,item_estoque_id:refri.id,quantidade:'1'}]);
        await trx('estoque_embalagens').insert({item_estoque_id:cerveja.id,nome:'Caixa 24',fator:'24'});
        await registrarMovimentacao(trx,{tipo:'INICIAL',usuario_id:usuario.id,chave_idempotencia:randomUUID(),motivo:'Carga fictícia de homologação',itens:[{item_estoque_id:cerveja.id,quantidade:'12'},{item_estoque_id:refri.id,quantidade:'2'}]});
    });
    console.log('Ambiente de homologação criado. Login: admin@resenha.test ou operador@resenha.test. Use a senha que você definiu. Abra o caixa pela interface antes das vendas.');
}finally{await db.destroy();}
