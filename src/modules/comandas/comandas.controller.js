import comandasService from "./comandas.service.js";
import { getIO } from "../../socket.js";

const emitir=(evento,dados)=>{
    try{
        getIO().to("comandas").emit(evento,dados);
    }catch{}
};

class ComandasController{
    async abrir(req,res,next){
        try{
            const {mesa_id,qr_token,cliente_nome}=req.body;

            if(!mesa_id&&!qr_token){
                return res.status(400).json({
                    status:"error",
                    message:"É necessário informar o ID da mesa ou o Token do QR Code."
                });
            }

            const contexto=req.contexto||{};
            contexto.usuarioId=req.usuario?.id;

            const resultado=await comandasService.abrir({
                mesa_id,
                qr_token,
                cliente_nome
            },contexto);

            emitir("comandas_lista_atualizada",{
                id:resultado.comanda.id,
                motivo:"comanda_aberta"
            });

            return res.status(201).json({
                status:"success",
                message:resultado.mensagem,
                data:{
                    comanda:resultado.comanda
                }
            });
        }catch(error){
            next(error);
        }
    }

    async listarTodos(req,res,next){
        try{
            const {
                status,
                mesa_id,
                pagina,
                limite
            }=req.query;

            const resultado=await comandasService.listarTodos({
                status:status?.trim()||undefined,
                mesa_id:mesa_id?parseInt(mesa_id,10):undefined,
                pagina:pagina?parseInt(pagina,10):1,
                limite:limite?parseInt(limite,10):10
            });

            return res.status(200).json({
                status:"success",
                data:resultado
            });
        }catch(error){
            next(error);
        }
    }

    async listarPorId(req,res,next){
        try{
            const comanda=await comandasService.listarPorId(req.params.id);

            return res.status(200).json({
                status:"success",
                data:{
                    comanda
                }
            });
        }catch(error){
            next(error);
        }
    }

    async solicitarPagamento(req,res,next){
        try{
            const contexto=req.contexto||{};
            contexto.usuarioId=req.usuario?.id;

            const comanda=await comandasService.solicitarPagamento(
                req.params.id,
                contexto
            );

            emitir("comanda_atualizada",{
                id:Number(req.params.id),
                motivo:"pagamento_solicitado"
            });

            return res.status(200).json({
                status:"success",
                message:"Comanda enviada para pagamento.",
                data:{
                    comanda
                }
            });
        }catch(error){
            next(error);
        }
    }

    async fechar(req,res,next){
        try{
            const contexto=req.contexto||{};
            contexto.usuarioId=req.usuario?.id;

            const comanda=await comandasService.fechar(
                req.params.id,
                {
                    metodo_pagamento:req.body.metodo_pagamento
                },
                contexto
            );

            emitir("comanda_atualizada",{
                id:Number(req.params.id),
                motivo:"comanda_paga"
            });

            return res.status(200).json({
                status:"success",
                message:"Pagamento realizado com sucesso.",
                data:{
                    comanda
                }
            });
        }catch(error){
            next(error);
        }
    }

    async cancelar(req,res,next){
        try{
            const contexto=req.contexto||{};
            contexto.usuarioId=req.usuario?.id;

            await comandasService.cancelar(
                req.params.id,
                contexto,
                req.body
            );

            emitir("comanda_atualizada",{
                id:Number(req.params.id),
                motivo:"comanda_cancelada"
            });

            return res.status(200).json({
                status:"success",
                message:"Comanda cancelada com sucesso."
            });
        }catch(error){
            next(error);
        }
    }
}

export default new ComandasController();