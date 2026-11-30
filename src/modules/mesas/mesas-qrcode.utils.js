export function montarPayloadQrCode({ numero, urlLink, imagem, nomeEstabelecimento }) {
    const estabelecimento = typeof nomeEstabelecimento === 'string' && nomeEstabelecimento.trim() ? nomeEstabelecimento.trim() : 'Estabelecimento';
    return { numero, estabelecimento, url_link: urlLink, imagem };
}
