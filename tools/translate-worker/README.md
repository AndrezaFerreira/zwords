# zwords-translate (tradutor próprio do ZWords)

Todo o ZWords traduz por este Worker gratuito da Cloudflare, sem Google.
Ele usa a IA da própria Cloudflare (Workers AI):

- `POST /translate {texts: [...]}`: tradução de frases (Llama 3.3 70B; reservas: Llama 3.1 8B e m2m100);
- `POST /meaning {sentence, phrase}`: como a palavra ou expressão se traduz **naquela frase**
  (Llama 3.3 70B; reserva: Llama 3.1 8B), com até 3 traduções e a classe gramatical.

Cada resposta fica guardada 30 dias, então cada frase só custa uma vez.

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
- Workers AI: 10 mil "neurons" por dia, o bastante para alguns milhares de frases e toques
  por dia; respostas repetidas vêm do cache e não gastam nada.
- Só o site do ZWords pode usar este tradutor.
