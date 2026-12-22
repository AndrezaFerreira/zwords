# Regras de revisão da lista de palavras (Ouvir / Pronúncia)

Checadas em cada bloco revisado. Toda proposta é trazida no chat antes de ser aplicada.

## Áudio
1. Sequência fixa: inglês, 3 s, português, 3 s.
2. Português com voz masculina brasileira: Microsoft Antonio (pt-BR-AntonioNeural), 30% mais lento.

## Tradução
3. A primeira tradução tem que estar certa e ser a mais usada no Brasil. Corrigir sentido trocado,
   falso cognato, grafia de Portugal ou antiga e frases longas no lugar de uma palavra.
4. Dois significados bem diferentes: falar os dois, com 3 s entre eles (can → poder, lata).
5. Pronomes na forma mais falada (it → isso, me → mim).
6. Plurais traduzidos no plural.
7. Verbos com "se" no infinitivo usam a forma com hífen: tornar-se, importar-se, casar-se
   (na tela, no balão e na fala). Passados conjugados também: tornou-se, instalou-se.

## Passados
8. Simple past na 3ª pessoa do singular (ate → comeu, were → foi/estava).
9. Past participle como particípio (eaten → comido, seen → visto).
10. Forma única para os dois usos na 3ª pessoa (looked → olhou).
11. Passado com outro sentido, como drunk: verbo e adjetivo (drunk → bebeu/bebido, bêbado).
12. Alinhamento com o presente: o passado começa pela mesma tradução do verbo no presente
    (live → morar, lived → morou).
12a. Quando o verbo no presente fala dois sentidos de verbo, o passado também fala os dois
    (play → jogar, tocar; played → jogou, tocou). Se o segundo sentido for substantivo
    (lock → fechadura, trancar), o passado fala só o verbo (locked → trancou).
12c. O passado tem que ser a mesma palavra em português que a base. Se a base é substantivo
    ou adjetivo (evidence → prova; evidenced → evidenciou), a base passa a falar o verbo também
    (evidence → prova, evidenciar). Passados raros feitos de substantivo (jobbed, guyed, sexed)
    saem da lista.
12b. Todo verbo irregular da lista tem os seus passados logo depois dele
    (lead → led → liderou). Se faltar, propor a inclusão.

## Duas pronúncias (heterônimos)
13. Quando a mesma palavra tem duas pronúncias com sentidos diferentes, cada sentido vem depois
    da sua própria pronúncia: inglês 1, 3 s, português 1, 3 s, inglês 2, 3 s, português 2
    (bow: bəʊ, arco · baʊ, reverência). A tela mostra "arco (bəʊ) · reverência (baʊ)".
    - Se a lista já tem uma linha para cada sentido (read/read passado, wound, dove, dogged),
      cada linha fica com a sua pronúncia e o seu sentido.
    - Conferir também quando só um sentido é falado: o áudio em inglês tem que ter a pronúncia
      desse sentido (ex.: export falado "exportar" precisa soar ɪkˈspɔːt, não ˈekspɔːt).
    - Tabelas: tools/heteronyms.tsv (uma linha, duas pronúncias) e tools/heteronyms_split.tsv
      (linhas separadas ou pronúncia única corrigida).

## O que remover
14. Nomes de pessoas, marcas, siglas, abreviações e prefixos.
15. Nacionalidades, povos, línguas, lugares, datas, planetas e interjeições.
    Exceção: meses e dias da semana ficam.
16. Palavras com erro de leitura e passados de palavras já removidas.
17. Nomes de pessoa, de lugar e marcas que aparecem na tradução da tela também saem
    (ex.: "véspera · Eva" → "véspera").
- Exceções: palavras de religião ficam e são tratadas como normais; frutas ficam.

## Controle
18. Depois de cada remoção, conferir a palavra que entra no fim do trecho revisado.
19. Sempre trazer as propostas no chat antes de aplicar.

## Homófonos
20. Palavras com a mesma pronúncia (to / two / too) mostram na tela e no balão a linha "soa como two (dois) · too (também)". O áudio não muda.
    - Lista em `data/listen/homophones.json` (chave `palavra`, ou `palavra|past` para a linha do passado, como read → red).
    - Só pares que soam igual no inglês americano (sotaque do áudio). Ficam de fora grafias britânica/americana da mesma palavra, nomes, siglas e palavras raras.
    - Em cada bloco revisado, conferir se palavras novas formam pares de som igual.

## Pronúncia na lista
21. Cada palavra da lista mostra a pronúncia ao lado do inglês ("the /ðiː/"). Depois de remontar os blocos em inglês ou em inglês + português, rodar `python3 tools/add_ear_ipa.py . ear` e `python3 tools/add_ear_ipa.py . ear_pt`.

## 22. Contexto entre parênteses
Quando a mesma tradução em português serve para duas palavras em inglês com sentidos diferentes (papel: role × paper; banco: bank × bench), a tela e o balão mostram o contexto entre parênteses depois dessa tradução: role → "papel (função)", paper → "papel (folha)". A primeira tradução não muda de lugar. O áudio não fala o contexto (say_texts.js remove tudo que está entre parênteses). Palavras de ligação e muito gerais (ser, só, bem, certo, claro, mesmo, próximo…) ficam sem contexto. Em cada bloco revisado, conferir se as traduções novas repetem uma tradução já usada com outro sentido.

22b. Também ganha contexto todo sentido que, sozinho, pode ser entendido de outro jeito: sobre (em cima) × sobre (assunto), ficar (tornar-se), programa (TV), troco (dinheiro), colher (frutas), cela (prisão), nota (dinheiro). Vale para a lista, o balão e o jogo, inclusive para o 1º sentido. No jogo, a peça mostra o contexto sempre que cabe (até 22 letras); parênteses de pronúncia ("usar (juːz)") nunca aparecem na peça. A revisão vai de 100 em 100 palavras, a partir da 1ª.

## 23. Tela do passado igual ao áudio
A linha do passado na tela mostra os mesmos sentidos que o áudio fala, na mesma ordem (thought fala "pensou, pensamento" → tela "passado de think · pensou · pensamento"). Quando o áudio fala um sentido que não é verbo (drunk, broke, lost, thought), a correção vai em `EN_PAST_PT` no listen.js. Em cada bloco revisado, rodar a conferência (pastcheck.js) e corrigir os que aparecerem.

## 24. Exemplo para cada sentido

Cada sentido mostrado no cartão (no máximo 4 linhas) tem uma frase de exemplo em inglês e a tradução em português do Brasil, escritas por nós.
- A frase usa a palavra exatamente como ela aparece na lista (increase, não increases; lost, não lose).
- Mostra aquele sentido: passado simples para "perdeu", particípio/adjetivo para "perdido", verbo ou substantivo conforme a pronúncia em palavras com duas pronúncias, e o contexto entre parênteses.
- Frases curtas (4 a 10 palavras), do dia a dia, nível fácil, sem nomes reais, marcas, lugares, religião ou política.
- A tradução é natural no Brasil e usa a palavra do sentido.
- Ficam em data/listen/examples.json ({"chave": [["sentido", "frase", "tradução"], …]}), com a chave igual à do "soa como" (palavra, palavra|past, palavra|plural).
- Em cada revisão de 100, escrevemos os exemplos das palavras do trecho e conferimos os que mudaram de sentido.

## 25. Sentido comum que falta

Em cada revisão de 100, além de conferir as traduções que estão na tela, perguntamos: falta algum sentido essencial para a comunicação do dia a dia?
- Exemplo: but tinha só "mas · porém" e faltava "exceto" ("Everyone came but me").
- Só entram sentidos frequentes no inglês falado e escrito do dia a dia, não sentidos técnicos, raros ou de gíria.
- O sentido novo entra na tela, no áudio (quando for diferente dos que já são falados), no balão de tradução e ganha uma frase de exemplo.

## 26. Tradução dos exemplos específica

Na frase de exemplo, a tradução fica tão específica quanto o inglês: homework → "lição de casa" (não só "lição"). Não encurtar nem generalizar o termo.

## 27. Exemplo coerente com o sentido

- A tradução do exemplo usa a palavra do sentido mostrado. Se o português natural usa outro verbo, troque a frase: "She did the dishes" vira "lavou a louça", não "fez"; use "She did her homework" → "fez a lição de casa".
- Nenhuma outra palavra da frase pode ter a mesma tradução do sentido: "fair and just" daria "justo e justo".
- watch no sentido de filme, TV, jogo ou série é "assistir", nunca "ver".

## 28. Prints enviados pela usuária

- Quando a usuária manda prints sem instrução, troque a tradução de cada exemplo mostrado pela tradução da extensão do navegador (a caixa cinza com destaque roxo).
- Mexa só nos exemplos que aparecem nos prints.
- ocean é sempre "oceano"; sea é "mar".

## 29. Padrão do app: voz americana, escrita britânica
A pronúncia (voz e áudio) é americana. A escrita das palavras segue a grafia britânica: colour, favourite, theatre, programme, judgement, afterwards, parlour, archaeologist, smouldering. Palavras novas (das temporadas de Friends ou de qualquer revisão) entram na grafia britânica quando ela existir; a grafia americana que aparecer num roteiro não é palavra nova.
