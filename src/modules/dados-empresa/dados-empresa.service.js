import connection from '../../database/connection.js';

const CAMPOS_PUBLICOS_OPCIONAIS = [
    'descricao_publica',
    'logo_url',
    'capa_url',
    'whatsapp',
    'horarios',
    'mensagem_fechado'
];

class DadosEmpresaService {
    formatarEmpresa(empresa) {
        if (!empresa) return null;

        return {
            id: empresa.id,
            nome: empresa.nome,
            razao_social: empresa.razao_social,
            documento_tipo: empresa.documento_tipo,
            documento: empresa.documento,
            contato: empresa.contato,
            endereco: empresa.endereco,
            descricao_publica: empresa.descricao_publica,
            logo_url: empresa.logo_url,
            capa_url: empresa.capa_url,
            whatsapp: empresa.whatsapp,
            horarios: empresa.horarios,
            mensagem_fechado: empresa.mensagem_fechado,
            criado_em: empresa.criado_em,
            atualizado_em: empresa.atualizado_em,
            alterado_por: empresa.alterado_por_id
                ? {
                    id: empresa.alterado_por_id,
                    nome: empresa.alterado_por_nome
                }
                : null
        };
    }

    async buscar() {
        const empresa = await connection('dados_empresa as de')
            .leftJoin('usuarios as u', 'de.alterado_por', 'u.id')
            .select(
                'de.id',
                'de.nome',
                'de.razao_social',
                'de.documento_tipo',
                'de.documento',
                'de.contato',
                'de.endereco',
                'de.descricao_publica',
                'de.logo_url',
                'de.capa_url',
                'de.whatsapp',
                'de.horarios',
                'de.mensagem_fechado',
                'de.criado_em',
                'de.atualizado_em',
                'u.id as alterado_por_id',
                'u.nome as alterado_por_nome'
            )
            .where('de.id', 1)
            .first();

        return this.formatarEmpresa(empresa);
    }

    async salvar(dados, contextoReq = {}) {
        const trx = await connection.transaction();

        try {
            const empresaAnterior = await trx('dados_empresa')
                .where({ id: 1 })
                .first();

            const dadosPersistencia = {
                nome: dados.nome,
                razao_social: dados.razao_social,
                documento_tipo: dados.documento_tipo,
                documento: dados.documento,
                contato: dados.contato,
                endereco: dados.endereco,
                alterado_por: contextoReq.usuarioId || null
            };

            for (const campo of CAMPOS_PUBLICOS_OPCIONAIS) {
                if (Object.prototype.hasOwnProperty.call(dados, campo)) {
                    dadosPersistencia[campo] = dados[campo];
                }
            }

            await trx('dados_empresa')
                .insert({
                    id: 1,
                    ...dadosPersistencia
                })
                .onConflict('id')
                .merge(dadosPersistencia);

            await trx('logs').insert({
                tipo: 'ACAO',
                usuario_id: contextoReq.usuarioId || null,
                metodo: contextoReq.reqMethod,
                endpoint: contextoReq.reqUrl,
                acao: empresaAnterior
                    ? 'DADOS_EMPRESA.ATUALIZAR'
                    : 'DADOS_EMPRESA.CRIAR',
                descricao: empresaAnterior
                    ? 'Dados cadastrais da empresa atualizados.'
                    : 'Dados cadastrais da empresa cadastrados.',
                payload: JSON.stringify({
                    registro_id: 1,
                    operacao: empresaAnterior ? 'atualizacao' : 'criacao',
                    campos_atualizados: Object.keys(dadosPersistencia)
                        .filter((campo) => campo !== 'alterado_por'),
                    contexto: {
                        ip: contextoReq.ip,
                        user_agent: contextoReq.userAgent
                    }
                })
            });

            await trx.commit();
        } catch (error) {
            await trx.rollback();
            throw error;
        }

        return this.buscar();
    }
}

export default new DadosEmpresaService();
