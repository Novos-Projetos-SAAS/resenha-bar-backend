import cron from 'node-cron';
import connection from '../database/connection.js';
import { getIO } from '../socket.js';


// Verificação a cada 5 min
cron.schedule('*/5 * * * *', async () => {
    try {

        const resultado = await connection.raw(`
               SELECT c.id as comanda_id, 
                      m.numero as numero_mesa,
                      COALESCE(MAX(ic.criado_em), 
                      c.criado_em) as ultimo_movimento
                 FROM comandas AS c
                 JOIN mesas         AS m  ON c.mesa_id     = m.id
            LEFT JOIN itens_comanda AS ic ON ic.comanda_id = c.id
                WHERE c.status = 'Aberta' 
                  AND c.deletado_em IS NULL
             GROUP BY c.id, m.numero
               HAVING COALESCE(MAX(ic.criado_em), c.criado_em) <= NOW() - INTERVAL '30 minutes'
               `);

        const mesasInativas = resultado.rows;

        if (mesasInativas.length > 0) {

            const io = getIO();

            mesasInativas.forEach(mesa => {
                io.to('garcom').emit('alerta_inatividade', {
                    comanda_id: mesa.comanda_id,
                    numero_mesa: mesa.numero_mesa,
                    mensagem: `Mesa ${mesa.numero_mesa} inativa há mais de 30 minutos! Vá oferecer algo.`
                });

            })

        } 

    } catch (error) {
        console.error('Erro ao rodar CRON de Inatividade:', error);
    }

});

