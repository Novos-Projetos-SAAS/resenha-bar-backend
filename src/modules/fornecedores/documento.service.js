import { EstoqueErro } from '../estoque/estoque.service.js';

export function normalizarCpf(valor) {
    if (typeof valor !== 'string') throw new EstoqueErro('Informe um CPF válido.');
    const cpf = valor.trim().replace(/[.-]/g, '');
    if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) throw new EstoqueErro('CPF inválido.');
    const digito = base => {
        const soma = [...base].reduce((s, n, i) => s + Number(n) * (base.length + 1 - i), 0);
        const resto = (soma * 10) % 11;
        return resto === 10 ? '0' : String(resto);
    };
    const base = cpf.slice(0,9), primeiro = digito(base);
    if (cpf !== base + primeiro + digito(base + primeiro)) throw new EstoqueErro('Dígitos verificadores do CPF inválidos.');
    return cpf;
}

export function exigirDocumento(dados) {
    if (!dados.cpf && !dados.cnpj) throw new EstoqueErro('Informe um CPF ou CNPJ válido para identificar o fornecedor.');
}
