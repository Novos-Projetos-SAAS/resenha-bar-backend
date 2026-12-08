import { EstoqueErro } from '../estoque/estoque.service.js';

export function normalizarCnpj(valor) {
    if (typeof valor !== 'string') throw new EstoqueErro('Informe um CNPJ válido.');
    const cnpj = valor.trim().toUpperCase().replace(/[.\/-]/g, '');
    if (!/^[A-Z0-9]{12}[0-9]{2}$/.test(cnpj) || /^(\d)\1{13}$/.test(cnpj)) throw new EstoqueErro('CNPJ inválido.');
    const digito = base => {
        let soma = 0;
        for (let i = base.length - 1, peso = 2; i >= 0; i--, peso = peso === 9 ? 2 : peso + 1) soma += (base.charCodeAt(i) - 48) * peso;
        const resto = soma % 11;
        return resto < 2 ? '0' : String(11 - resto);
    };
    const base = cnpj.slice(0, 12);
    const primeiro = digito(base);
    if (cnpj !== base + primeiro + digito(base + primeiro)) throw new EstoqueErro('Dígitos verificadores do CNPJ inválidos.');
    return cnpj;
}

const texto = (v, max) => typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
const endereco = (d = {}) => ({
    logradouro: texto(d.logradouro, 180), numero: texto(d.numero, 30), complemento: texto(d.complemento, 120),
    bairro: texto(d.bairro, 100), cidade: texto(d.cidade, 100), uf: texto(d.uf, 2), cep: texto(d.cep, 10)
});

export const provedores = [
    {
        nome: 'OpenCNPJ', url: c => 'https://kitana.opencnpj.com/cnpj/' + c,
        mapear: p => {
            if (p?.success !== true || !p.data) return null;
            const d = p.data;
            return { cnpj: d.cnpj, nome: d.razaoSocial, nome_fantasia: d.nomeFantasia, telefone: d.telefone, email: d.email, endereco: endereco({ ...d, cidade: d.municipio }) };
        }
    },
    {
        nome: 'CNPJá', alfanumerico: true, url: c => 'https://api.cnpja.com/v2/establishments/' + c,
        mapear: d => ({ cnpj: d?.taxId, nome: d?.company?.name, nome_fantasia: d?.tradeName,
            telefone: d?.phones?.[0]?.number,
            email: d?.emails?.[0]?.address,
            endereco: endereco({ logradouro: d?.address?.street, numero: String(d?.address?.number ?? ''), complemento: d?.address?.details,
                bairro: d?.address?.district, cidade: d?.address?.city, uf: d?.address?.state, cep: d?.address?.postalCode }) })
    },
    {
        nome: 'BrasilAPI', alfanumerico: true, url: c => 'https://brasilapi.com.br/api/cnpj/v1/' + c,
        mapear: d => ({ cnpj: d?.cnpj, nome: d?.razao_social, nome_fantasia: d?.nome_fantasia, telefone: d?.ddd_telefone_1,
            email: d?.email, endereco: endereco({ ...d, cidade: d?.municipio }) })
    },
    {
        nome: 'CNPJ.ws', url: c => 'https://publica.cnpj.ws/cnpj/' + c,
        mapear: d => {
            const e = d?.estabelecimento;
            if (!e) return null;
            return { cnpj: e.cnpj, nome: d.razao_social, nome_fantasia: e.nome_fantasia, telefone: e.telefone1 ? String(e.ddd1 ?? '') + e.telefone1 : null,
                email: e.email, endereco: endereco({ ...e, cidade: e.cidade?.nome, uf: e.estado?.sigla }) };
        }
    }
];

export function criarConsultaCnpj({ fetcher = globalThis.fetch, agora = Date.now, fontes = provedores } = {}) {
    const cache = new Map();
    const pendentes = new Map();
    const bloqueados = new Map();
    async function buscar(cnpj) {
        let ausencias = 0;
        let tentativas = 0;
        const alfanumerico = /[A-Z]/.test(cnpj);
        // Evita enviar o formato novo a integrações legadas sem suporte confirmado.
        const elegiveis = alfanumerico ? fontes.filter(f => f.alfanumerico) : fontes;
        for (const fonte of elegiveis) {
            if ((bloqueados.get(fonte.nome) ?? 0) > agora()) continue;
            tentativas++;
            try {
                const res = await fetcher(fonte.url(cnpj), { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(2500), redirect: 'error' });
                if (res.status === 404) { ausencias++; continue; }
                if (res.status === 429) {
                    const segundos = Number(res.headers?.get('retry-after'));
                    bloqueados.set(fonte.nome, agora() + Math.min(600000, Math.max(60000, Number.isFinite(segundos) ? segundos * 1000 : 60000)));
                    continue;
                }
                if (!res.ok) continue;
                const dados = fonte.mapear(await res.json());
                if (!dados || !texto(dados.nome, 160) || normalizarCnpj(String(dados.cnpj ?? '')) !== cnpj) continue;
                const resultado = { cnpj, nome: texto(dados.nome, 160), nome_fantasia: texto(dados.nome_fantasia, 160),
                    telefone: texto(dados.telefone, 40), email: texto(dados.email, 160), endereco: dados.endereco, provedor: fonte.nome };
                if (cache.size >= 500) cache.delete(cache.keys().next().value);
                cache.set(cnpj, { resultado, expira: agora() + 86400000 });
                return resultado;
            } catch { /* Falha de uma fonte não impede as demais. */ }
        }
        if (tentativas === elegiveis.length && ausencias === tentativas && tentativas > 0) throw new EstoqueErro('CNPJ não localizado nas bases consultadas. Confira o documento ou cadastre manualmente.', 404);
        throw new EstoqueErro(alfanumerico ? 'Não foi possível consultar este CNPJ alfanumérico nas fontes externas. O documento válido pode ser cadastrado manualmente.' : 'Consulta de CNPJ indisponível. Você pode cadastrar manualmente.', 503);
    }
    return async valor => {
        const cnpj = normalizarCnpj(valor);
        const existente = cache.get(cnpj);
        if (existente?.expira > agora()) return estruturado(existente.resultado);
        if (pendentes.has(cnpj)) return estruturado(await pendentes.get(cnpj));
        if (pendentes.size >= 10) throw new EstoqueErro('Muitas consultas simultâneas. Tente novamente.', 429);
        const promessa = buscar(cnpj);
        pendentes.set(cnpj, promessa);
        try { return estruturado(await promessa); } finally { pendentes.delete(cnpj); }
    };
}
const estruturado = v => structuredClone(v);
export const consultarCnpj = criarConsultaCnpj();
