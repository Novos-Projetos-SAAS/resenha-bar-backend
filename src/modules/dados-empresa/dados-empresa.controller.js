import dadosEmpresaService from './dados-empresa.service.js';
import lancarErro from '../../utils/error.utils.js';

function normalizarTextoOpcional(valor, limite, rotulo) {
    if (valor === undefined) return undefined;
    if (valor === null) return null;

    if (typeof valor !== 'string') {
        lancarErro(`${rotulo} deve ser um texto.`, 400);
    }

    const texto = valor.trim();

    if (!texto) return null;

    if (texto.length > limite) {
        lancarErro(`${rotulo} deve possuir no máximo ${limite} caracteres.`, 400);
    }

    return texto;
}

function normalizarUrlOpcional(valor, rotulo) {
    const texto = normalizarTextoOpcional(valor, 500, rotulo);

    if (!texto) return texto;

    try {
        const url = new URL(texto);

        if (!['http:', 'https:'].includes(url.protocol)) {
            throw new Error('protocolo inválido');
        }
    } catch {
        lancarErro(`${rotulo} deve ser uma URL HTTP ou HTTPS válida.`, 400);
    }

    return texto;
}

class DadosEmpresaController {
    async buscar(req, res, next) {
        try {
            const empresa = await dadosEmpresaService.buscar();

            return res.status(200).json({
                status: 'success',
                data: { empresa }
            });
        } catch (error) {
            next(error);
        }
    }

    async salvar(req, res, next) {
        try {
            const body = req.body || {};
            const {
                nome,
                razao_social,
                documento_tipo,
                documento,
                contato,
                endereco
            } = body;

            const nomeTratado = typeof nome === 'string' ? nome.trim() : '';
            const razaoSocialTratada = typeof razao_social === 'string'
                ? razao_social.trim()
                : '';
            const documentoTipoTratado = typeof documento_tipo === 'string'
                ? documento_tipo.trim().toLowerCase()
                : '';
            const documentoTratado = String(documento ?? '').replace(/\D/g, '');
            const contatoTratado = typeof contato === 'string' ? contato.trim() : '';
            const enderecoTratado = typeof endereco === 'string' ? endereco.trim() : '';

            if (
                !nomeTratado ||
                !razaoSocialTratada ||
                !documentoTipoTratado ||
                !documentoTratado ||
                !contatoTratado ||
                !enderecoTratado
            ) {
                lancarErro('Preencha todos os dados obrigatórios da empresa.', 400);
            }

            if (!['cpf', 'cnpj'].includes(documentoTipoTratado)) {
                lancarErro('O tipo de documento deve ser CPF ou CNPJ.', 400);
            }

            const tamanhoDocumento = documentoTipoTratado === 'cpf' ? 11 : 14;

            if (documentoTratado.length !== tamanhoDocumento) {
                lancarErro(
                    `O ${documentoTipoTratado.toUpperCase()} deve possuir ${tamanhoDocumento} números.`,
                    400
                );
            }

            if (nomeTratado.length > 120) {
                lancarErro('O nome deve possuir no máximo 120 caracteres.', 400);
            }

            if (razaoSocialTratada.length > 160) {
                lancarErro('A razão social deve possuir no máximo 160 caracteres.', 400);
            }

            if (contatoTratado.length > 20) {
                lancarErro('O contato deve possuir no máximo 20 caracteres.', 400);
            }

            if (enderecoTratado.length > 255) {
                lancarErro('O endereço deve possuir no máximo 255 caracteres.', 400);
            }

            const dadosSalvar = {
                nome: nomeTratado,
                razao_social: razaoSocialTratada,
                documento_tipo: documentoTipoTratado,
                documento: documentoTratado,
                contato: contatoTratado,
                endereco: enderecoTratado
            };

            if (Object.prototype.hasOwnProperty.call(body, 'descricao_publica')) {
                dadosSalvar.descricao_publica = normalizarTextoOpcional(
                    body.descricao_publica,
                    2000,
                    'A descrição pública'
                );
            }

            if (Object.prototype.hasOwnProperty.call(body, 'logo_url')) {
                dadosSalvar.logo_url = normalizarUrlOpcional(body.logo_url, 'A URL do logo');
            }

            if (Object.prototype.hasOwnProperty.call(body, 'capa_url')) {
                dadosSalvar.capa_url = normalizarUrlOpcional(body.capa_url, 'A URL da capa');
            }

            if (Object.prototype.hasOwnProperty.call(body, 'whatsapp')) {
                dadosSalvar.whatsapp = normalizarTextoOpcional(body.whatsapp, 30, 'O WhatsApp');
            }

            if (Object.prototype.hasOwnProperty.call(body, 'mensagem_fechado')) {
                dadosSalvar.mensagem_fechado = normalizarTextoOpcional(
                    body.mensagem_fechado,
                    255,
                    'A mensagem de estabelecimento fechado'
                );
            }

            if (Object.prototype.hasOwnProperty.call(body, 'horarios')) {
                if (
                    body.horarios !== null &&
                    (typeof body.horarios !== 'object' || Array.isArray(body.horarios))
                ) {
                    lancarErro('Os horários devem ser enviados como um objeto JSON.', 400);
                }

                dadosSalvar.horarios = body.horarios;
            }

            req.contexto.usuarioId = req.usuario?.id;

            const empresa = await dadosEmpresaService.salvar(dadosSalvar, req.contexto);

            return res.status(200).json({
                status: 'success',
                message: 'Dados da empresa salvos com sucesso.',
                data: { empresa }
            });
        } catch (error) {
            next(error);
        }
    }
}

export default new DadosEmpresaController();
