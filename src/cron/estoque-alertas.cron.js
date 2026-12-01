import cron from 'node-cron';
import connection from '../database/connection.js';
import { reconciliarAlertasEstoque } from '../modules/estoque/alertas-estoque.service.js';

let executando=false;
cron.schedule('* * * * *',async()=>{
    if(executando)return;
    executando=true;
    try{await reconciliarAlertasEstoque(connection);}
    catch(e){console.warn('Falha na reconciliação de alertas de estoque:',e?.message||e);}
    finally{executando=false;}
});
