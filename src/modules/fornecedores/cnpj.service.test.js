import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizarCnpj, criarConsultaCnpj, provedores } from './cnpj.service.js';
const cnpj = '00000000000191';
const resposta = (status, body) => ({ status, ok: status === 200, headers: { get: () => null }, json: async () => body });
test('valida CNPJ numérico e alfanumérico', () => {
    assert.equal(normalizarCnpj('00.000.000/0001-91'), cnpj);
    assert.equal(normalizarCnpj('12.ABC.345/01DE-35'), '12ABC34501DE35');
    assert.throws(() => normalizarCnpj('00.000.000/0001-90'));
    assert.throws(() => normalizarCnpj('00000000000000'));
    assert.throws(() => normalizarCnpj('12ABC34501DE34'));
});
test('usa OpenCNPJ, remove campos não necessários e mantém cache', async () => {
    let chamadas = 0;
    const consulta = criarConsultaCnpj({ fetcher: async () => {
        chamadas++;
        return resposta(200, { success: true, data: { cnpj, razaoSocial: 'Empresa', nomeFantasia: 'Loja', municipio: 'Brasília', socios: ['não importar'] } });
    } });
    const a = await consulta(cnpj);
    assert.equal(a.nome, 'Empresa');
    assert.equal(a.endereco.cidade, 'Brasília');
    assert.equal(a.provedor, 'OpenCNPJ');
    assert.equal(a.socios, undefined);
    a.nome = 'alterado';
    assert.equal((await consulta(cnpj)).nome, 'Empresa');
    assert.equal(chamadas, 1);
});
test('fallback para CNPJá quando a primeira API falha', async () => {
    const urls = [];
    const consulta = criarConsultaCnpj({ fetcher: async url => {
        urls.push(url);
        return urls.length === 1 ? resposta(503) : resposta(200, { taxId: cnpj, company: { name: 'Empresa' }, tradeName: 'Loja', phones: [{number:'+5561999999999'}], address: { city: 'Brasília', state: 'DF', postalCode:'70000000' } });
    } });
    const dados = await consulta(cnpj);
    assert.equal(dados.provedor, 'CNPJá');
    assert.equal(dados.nome_fantasia, 'Loja');
    assert.equal(dados.telefone, '+5561999999999');
    assert.equal(dados.endereco.cep, '70000000');
    assert.equal(urls[1], 'https://api.cnpja.com/v2/establishments/' + cnpj);
    assert.equal(urls.length, 2);
});
test('rejeita retorno com CNPJ divergente e tenta fonte seguinte', async () => {
    let chamadas = 0;
    const consulta = criarConsultaCnpj({ fetcher: async () => ++chamadas === 1
        ? resposta(200, { success: true, data: { cnpj: '06990590000123', razaoSocial: 'Outra' } })
        : resposta(200, { taxId: cnpj, company: { name: 'Correta' } }) });
    assert.equal((await consulta(cnpj)).nome, 'Correta');
});
test('404 geral é diferente de indisponibilidade', async () => {
    await assert.rejects(criarConsultaCnpj({ fetcher: async () => resposta(404) })(cnpj), { status: 404 });
    await assert.rejects(criarConsultaCnpj({ fetcher: async () => resposta(503) })(cnpj), { status: 503 });
});
test('consultas simultâneas do mesmo CNPJ compartilham requisição', async () => {
    let chamadas = 0;
    const consulta = criarConsultaCnpj({ fetcher: async () => {
        chamadas++;
        return resposta(200, { success: true, data: { cnpj, razaoSocial: 'Empresa' } });
    } });
    await Promise.all([consulta(cnpj), consulta(cnpj)]);
    assert.equal(chamadas, 1);
});
test('consulta alfanumérico na v2 sem passar por fontes legadas', async () => {
    const doc = '12ABC34501DE35';
    const urls = [];
    const consulta = criarConsultaCnpj({ fetcher: async url => {
        urls.push(url);
        return resposta(200, {taxId:doc, company:{name:'Empresa fictícia'}, tradeName:'Teste'});
    } });
    assert.equal((await consulta('12.ABC.345/01DE-35')).cnpj, doc);
    assert.deepEqual(urls, ['https://api.cnpja.com/v2/establishments/' + doc]);
});
test('alfanumérico ausente nas fontes compatíveis retorna 404', async () => {
    await assert.rejects(criarConsultaCnpj({fetcher:async()=>resposta(404)})('12ABC34501DE35'), {status:404});
});
test('429 suspende temporariamente a fonte limitada', async () => {
    let chamadas = 0;
    const consulta = criarConsultaCnpj({ fontes: [provedores[0]], fetcher: async () => { chamadas++; return resposta(429); } });
    await assert.rejects(consulta(cnpj), { status: 503 });
    await assert.rejects(consulta(cnpj), { status: 503 });
    assert.equal(chamadas, 1);
});
