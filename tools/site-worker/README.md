# ZWords na Cloudflare, só para pessoas autorizadas

O site inteiro (ZWords, Ouvir, Livros) e o tradutor (`/api`) ficam num único
Worker da Cloudflare, publicado direto deste repositório a cada atualização.
O Cloudflare Access pede o e-mail na entrada e só deixa passar quem está na lista.

## 1. Publicar o site

1. https://dash.cloudflare.com › **Compute** › **Workers & Pages** › **Create** › **Connect GitHub**.
2. Autorize a Cloudflare no GitHub e escolha o repositório **AndrezaFerreira/zwords**.
3. Nome do projeto: **`zwords`**. Deixe *Build command* vazio e *Deploy command* como
   `npx wrangler deploy`. Toque em **Deploy**.
4. Ao terminar, o site fica em `https://zwords.zwords-api.workers.dev`.
   (O tradutor e a ligação com a IA já vêm do arquivo `wrangler.jsonc`.)

## 2. Fechar com login (Cloudflare Access)

1. Na página do Worker **zwords** › **Settings** › **Domains & Routes**.
2. Em **workers.dev**, ative **Cloudflare Access** (e também em **Preview URLs**).
   Se pedir, escolha um nome para a equipe e o plano **Free** do Zero Trust.
3. Abra **Manage Cloudflare Access** (ou Zero Trust › Access › Applications › zwords) ›
   **Policies** › edite a regra: *Action* **Allow**, *Include* **Emails** e escreva os e-mails autorizados.
4. Em **Settings** da aplicação, ajuste *Session Duration* para **1 month** (entrar uma vez por mês).

## 3. Fechar as portas antigas

1. GitHub › repositório **zwords** › **Settings** › **Pages** › **Unpublish site**
   (ou *Source*: **None**). O endereço `andrezaferreira.github.io/zwords` deixa de existir.
2. Cloudflare › Workers › **zwords-translate** › **Settings** › **Delete**
   (o tradutor agora fica dentro do site, protegido pelo login).

## Arquivos grandes

A Cloudflare aceita até 25 MB por arquivo. `data/02_cards_words.json` é guardado em
partes em `data/parts/` (o app junta as partes). Sempre que ele mudar, rode
`python3 tools/split_large_data.py`. Arquivos que não vão para o site estão em `.assetsignore`.
