import produtosService from "./produtos.service.js";

const prepararContexto=req=>{
    if(!req.contexto)req.contexto={};
    req.contexto.usuarioId=req.usuario?.id;
    return req.contexto;
};

class ProdutosController{
    async listarTodos(req,res,next){
        try{
            const {
                termo,
                ativo,
                pagina,
                limite,
                categoria_produtos_id,
                somente_com_preco,
                somente_disponiveis
            }=req.query;

            const filtros={
                termo:termo?termo.trim():"",
                categoria_produtos_id:categoria_produtos_id
                    ?parseInt(categoria_produtos_id,10)
                    :undefined,
                pagina:pagina?parseInt(pagina,10):1,
                limite:limite?parseInt(limite,10):12,
                somente_com_preco:somente_com_preco==="true",
                somente_disponiveis:somente_disponiveis==="true"
            };

            if(ativo==="true")filtros.ativo=true;
            if(ativo==="false")filtros.ativo=false;

            const resultado=await produtosService.listarTodos(filtros);

            return res.status(200).json({
                status:"success",
                message:"Produtos listados com sucesso.",
                data:resultado
            });
        }catch(error){
            next(error);
        }
    }

    async listarCategoriasAtivas(req,res,next){
        try{
            const categorias=await produtosService.listarCategoriasAtivas();

            return res.status(200).json({
                status:"success",
                data:{categorias}
            });
        }catch(error){
            next(error);
        }
    }

    async listarPorId(req,res,next){
        try{
            const produto=await produtosService.listarPorId(req.params.id);

            return res.status(200).json({
                status:"success",
                message:"Produto encontrado com sucesso.",
                data:{produto}
            });
        }catch(error){
            next(error);
        }
    }

    async criar(req,res,next){
        try{
            const {
                nome,
                descricao,
                preco,
                categoria_produtos_id
            }=req.body;

            const precoNumerico=Number(preco);
            const categoriaId=Number(categoria_produtos_id);

            if(
                !nome?.trim()||
                !Number.isFinite(precoNumerico)||
                precoNumerico<=0||
                !Number.isInteger(categoriaId)
            ){
                return res.status(400).json({
                    status:"error",
                    message:"Nome, preço maior que zero e categoria são obrigatórios."
                });
            }

            const produto=await produtosService.criar({
                nome:nome.trim(),
                descricao:descricao?.trim()||null,
                preco:precoNumerico,
                categoria_produtos_id:categoriaId
            },prepararContexto(req));

            return res.status(201).json({
                status:"success",
                message:"Produto criado com sucesso.",
                data:{produto}
            });
        }catch(error){
            next(error);
        }
    }

    async editar(req,res,next){
        try{
            const {
                nome,
                descricao,
                preco,
                categoria_produtos_id
            }=req.body;

            if(
                nome===undefined&&
                descricao===undefined&&
                preco===undefined&&
                categoria_produtos_id===undefined
            ){
                return res.status(400).json({
                    status:"error",
                    message:"Nenhum dado fornecido para atualização."
                });
            }

            const atualizacoes={};

            if(nome!==undefined){
                if(!String(nome).trim()){
                    return res.status(400).json({
                        status:"error",
                        message:"O nome do produto não pode ficar vazio."
                    });
                }

                atualizacoes.nome=String(nome).trim();
            }

            if(descricao!==undefined){
                atualizacoes.descricao=String(descricao).trim()||null;
            }

            if(preco!==undefined){
                const precoNumerico=Number(preco);

                if(
                    !Number.isFinite(precoNumerico)||
                    precoNumerico<=0
                ){
                    return res.status(400).json({
                        status:"error",
                        message:"O preço deve ser maior que zero."
                    });
                }

                atualizacoes.preco=precoNumerico;
            }

            if(categoria_produtos_id!==undefined){
                const categoriaId=Number(categoria_produtos_id);

                if(
                    !Number.isInteger(categoriaId)||
                    categoriaId<=0
                ){
                    return res.status(400).json({
                        status:"error",
                        message:"Selecione uma categoria válida."
                    });
                }

                atualizacoes.categoria_produtos_id=categoriaId;
            }

            const produto=await produtosService.editar(
                atualizacoes,
                req.params.id,
                prepararContexto(req)
            );

            return res.status(200).json({
                status:"success",
                message:"Produto atualizado com sucesso.",
                data:{produto}
            });
        }catch(error){
            next(error);
        }
    }

    async inativar(req,res,next){
        try{
            await produtosService.inativar(
                req.params.id,
                prepararContexto(req)
            );

            return res.status(200).json({
                status:"success",
                message:"Produto inativado com sucesso."
            });
        }catch(error){
            next(error);
        }
    }

    async reativar(req,res,next){
        try{
            await produtosService.reativar(
                req.params.id,
                prepararContexto(req)
            );

            return res.status(200).json({
                status:"success",
                message:"Produto reativado com sucesso."
            });
        }catch(error){
            next(error);
        }
    }
}

export default new ProdutosController();