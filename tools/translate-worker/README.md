# zwords-translate (tradutor próprio do ZWords)

Quando o Google bloqueia o celular por "excesso de pedidos", o ZWords passa a
traduzir por este Worker gratuito da Cloudflare. Ele tenta o Google a partir da
Cloudflare (outro endereço, sem o bloqueio do celular) e, se não der, usa a
tradução por IA da própria Cloudflare (Workers AI). Cada frase traduzida fica
guardada 30 dias, então só custa uma vez.

## Publicar pelo painel da Cloudflare (5 minutos, sem instalar nada)

1. Entre em https://dash.cloudflare.com com a mesma conta do `zwords-api`.
2. **Workers & Pages** › **Create** › **Create Worker** (ou "Start with Hello World").
3. Em **Worker name**, escreva exatamente: `zwords-translate` › **Deploy**.
4. Clique em **Edit code**, apague tudo, cole o arquivo `worker.js` desta pasta e clique em **Deploy**.
5. Volte para a página do Worker › **Settings** › **Bindings** › **Add binding** › **Workers AI**.
   Em **Variable name** escreva exatamente `AI` › **Add binding** (ou **Deploy**).
6. Teste no navegador: `https://zwords-translate.zwords-api.workers.dev/health`
   Deve aparecer `{"ok":true,"ai":true}`.

Pronto: o ZWords já usa esse endereço sozinho.

## Limites (plano gratuito)

- 100 mil pedidos por dia no Worker.
- Workers AI: 10 mil "neurons" por dia (cerca de alguns milhares de frases); só é usado
  quando o Google também falha na Cloudflare, e cada frase fica em cache.
- Só o site do ZWords pode usar este tradutor.
