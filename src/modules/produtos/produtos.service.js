import { filtrarDisponiveisEstoque } from '../estoque/disponibilidade.query.js';
import connection from "../../database/connection.js";
import lancarErro from "../../utils/error.utils.js";

class ProdutosService{
    async listarTodos({
        termo="",
        categoria_produtos_id,
        ativo,
        somente_com_preco=false,
        somente_disponiveis=false,
        pagina=1,
        limite=12
    }){
        const paginaAtual=Math.max(Number(pagina)||1,1);
        const limiteAtual=Math.min(Math.max(Number(limite)||12,1),100);
        const offset=(paginaAtual-1)*limiteAtual;

        const queryBuilder=connection("produtos as p")
            .join(
                "categorias_produtos as c",
                "p.categoria_produtos_id",
                "c.id"
            )
            .select(
                "p.id",
                "p.nome",
                "p.descricao",
                "p.preco",
                "p.ativo",
                "p.categoria_produtos_id",
                "c.nome as categoria_nome",
                "p.criado_em",
                "p.atualizado_em",
                "p.deletado_em"
            );

        const countBuilder=connection("produtos as p")
            .join(
                "categorias_produtos as c",
                "p.categoria_produtos_id",
                "c.id"
            )
            .count("p.id as total");

        if(ativo!==undefined){
            queryBuilder.where("p.ativo",ativo);
            countBuilder.where("p.ativo",ativo);
        }

        if(somente_com_preco){
            queryBuilder.where("p.preco",">",0);
            countBuilder.where("p.preco",">",0);
        }

        if(somente_disponiveis){
            for (const query of [queryBuilder,countBuilder]) {
                query.where('p.ativo',true).where('c.ativo',true).whereNull('p.deletado_em').whereNull('c.deletado_em').where('p.preco','>',0).modify(filtrarDisponiveisEstoque);
            }
        }

        if(categoria_produtos_id){
            queryBuilder.where(
                "p.categoria_produtos_id",
                categoria_produtos_id
            );

            countBuilder.where(
                "p.categoria_produtos_id",
                categoria_produtos_id
            );
        }

        if(termo){
            const termoNumerico=parseInt(termo,10);
            const termoEhNumero=!Number.isNaN(termoNumerico);

            const aplicarBusca=function(){
                this.where(
                    "p.nome",
                    "ilike",
                    `%${termo}%`
                )
                    .orWhere(
                        "p.descricao",
                        "ilike",
                        `%${termo}%`
                    )
                    .orWhere(
                        "c.nome",
                        "ilike",
                        `%${termo}%`
                    );

                if(termoEhNumero){
                    this.orWhere(
                        "p.id",
                        termoNumerico
                    );
                }
            };

            queryBuilder.where(aplicarBusca);
            countBuilder.where(aplicarBusca);
        }

        const [produtos,[{total}]]=await Promise.all([
            queryBuilder
                .orderBy("p.nome","asc")
                .limit(limiteAtual)
                .offset(offset),
            countBuilder
        ]);

        const totalRegistros=Number(total||0);

        return {
            produtos,
            paginacao:{
                total_registros:totalRegistros,
                pagina_atual:paginaAtual,
                limite_por_pagina:limiteAtual,
                total_paginas:Math.max(
                    Math.ceil(totalRegistros/limiteAtual),
                    1
                )
            }
        };
    }

    async listarCategoriasAtivas(){
        return connection("categorias_produtos")
            .select("id","nome")
            .where({ativo:true})
            .whereNull("deletado_em")
            .orderBy("nome","asc");
    }

    async listarPorId(id){
        const produto=await connection("produtos as p")
            .join(
                "categorias_produtos as c",
                "p.categoria_produtos_id",
                "c.id"
            )
            .select(
                "p.id",
                "p.nome",
                "p.descricao",
                "p.preco",
                "p.ativo",
                "p.categoria_produtos_id",
                "c.nome as categoria_nome",
                "p.criado_em",
                "p.atualizado_em",
                "p.deletado_em"
            )
            .where("p.id",id)
            .first();

        if(!produto){
            lancarErro(
                "Produto não encontrado.",
                404
            );
        }

        return produto;
    }

    async criar({
        nome,
        descricao,
        preco,
        categoria_produtos_id
    },contextoReq){
        const trx=await connection.transaction();
        let novoProdutoId;

        try{
            const categoria=await trx("categorias_produtos")
                .where({
                    id:categoria_produtos_id,
                    ativo:true
                })
                .whereNull("deletado_em")
                .first();

            if(!categoria){
                lancarErro(
                    "Categoria não encontrada ou inativa.",
                    400
                );
            }

            const [novoProduto]=await trx("produtos")
                .insert({
                    nome,
                    descricao,
                    preco,
                    categoria_produtos_id
                })
                .returning("*");

            novoProdutoId=novoProduto.id;

            await trx("logs").insert({
                tipo:"ACAO",
                usuario_id:contextoReq.usuarioId,
                metodo:contextoReq.reqMethod,
                endpoint:contextoReq.reqUrl,
                acao:"PRODUTOS.CRIAR",
                descricao:`Produto criado: ${novoProduto.id} - ${nome}`,
                payload:JSON.stringify({
                    dados_inseridos:{
                        nome,
                        descricao,
                        preco,
                        categoria_produtos_id
                    },
                    contexto:{
                        ip:contextoReq.ip,
                        user_agent:contextoReq.userAgent
                    }
                })
            });

            await trx.commit();
        }catch(error){
            await trx.rollback();
            throw error;
        }

        return this.listarPorId(novoProdutoId);
    }

    async editar(atualizacoes,produtoId,contextoReq){
        const trx=await connection.transaction();

        try{
            const produtoExistente=await trx("produtos")
                .where({id:produtoId})
                .first();

            if(!produtoExistente){
                lancarErro(
                    "Produto não encontrado.",
                    404
                );
            }

            if(
                atualizacoes.categoria_produtos_id!==undefined&&
                atualizacoes.categoria_produtos_id!==
                    produtoExistente.categoria_produtos_id
            ){
                const categoriaValida=await trx("categorias_produtos")
                    .where({
                        id:atualizacoes.categoria_produtos_id,
                        ativo:true
                    })
                    .whereNull("deletado_em")
                    .first();

                if(!categoriaValida){
                    lancarErro(
                        "A nova categoria não existe ou está inativa.",
                        400
                    );
                }
            }

            await trx("produtos")
                .where({id:produtoId})
                .update(atualizacoes);

            await trx("logs").insert({
                tipo:"ACAO",
                usuario_id:contextoReq.usuarioId,
                metodo:contextoReq.reqMethod,
                endpoint:contextoReq.reqUrl,
                acao:"PRODUTOS.EDITAR",
                descricao:`Produto atualizado: ${produtoId}`,
                payload:JSON.stringify({
                    atualizacoes,
                    contexto:{
                        ip:contextoReq.ip,
                        user_agent:contextoReq.userAgent
                    }
                })
            });

            await trx.commit();
        }catch(error){
            await trx.rollback();
            throw error;
        }

        return this.listarPorId(produtoId);
    }

    async inativar(produtoId,contextoReq){
        const trx=await connection.transaction();

        try{
            const produto=await trx("produtos")
                .where({id:produtoId})
                .first();

            if(!produto){
                lancarErro(
                    "Produto não encontrado.",
                    404
                );
            }

            if(!produto.ativo){
                lancarErro(
                    "Produto já está inativo.",
                    400
                );
            }

            await trx("produtos")
                .where({id:produtoId})
                .update({
                    ativo:false,
                    deletado_em:trx.fn.now()
                });

            await trx("logs").insert({
                tipo:"ACAO",
                usuario_id:contextoReq.usuarioId,
                metodo:contextoReq.reqMethod,
                endpoint:contextoReq.reqUrl,
                acao:"PRODUTOS.INATIVAR",
                descricao:`Produto inativado: ${produtoId} - ${produto.nome}`,
                payload:JSON.stringify({
                    contexto:{
                        ip:contextoReq.ip,
                        user_agent:contextoReq.userAgent
                    }
                })
            });

            await trx.commit();
        }catch(error){
            await trx.rollback();
            throw error;
        }
    }

    async reativar(produtoId,contextoReq){
        const trx=await connection.transaction();

        try{
            const produto=await trx("produtos")
                .where({id:produtoId})
                .first();

            if(!produto){
                lancarErro(
                    "Produto não encontrado.",
                    404
                );
            }

            if(produto.ativo){
                lancarErro(
                    "Este produto já está ativo.",
                    400
                );
            }

            const categoria=await trx("categorias_produtos")
                .where({
                    id:produto.categoria_produtos_id,
                    ativo:true
                })
                .whereNull("deletado_em")
                .first();

            if(!categoria){
                lancarErro(
                    "Reative a categoria do produto antes de reativá-lo.",
                    400
                );
            }

            await trx("produtos")
                .where({id:produtoId})
                .update({
                    ativo:true,
                    deletado_em:null
                });

            await trx("logs").insert({
                tipo:"ACAO",
                usuario_id:contextoReq.usuarioId,
                metodo:contextoReq.reqMethod,
                endpoint:contextoReq.reqUrl,
                acao:"PRODUTOS.REATIVAR",
                descricao:`Produto reativado: ${produtoId} - ${produto.nome}`,
                payload:JSON.stringify({
                    contexto:{
                        ip:contextoReq.ip,
                        user_agent:contextoReq.userAgent
                    }
                })
            });

            await trx.commit();
        }catch(error){
            await trx.rollback();
            throw error;
        }
    }
}

export default new ProdutosService();