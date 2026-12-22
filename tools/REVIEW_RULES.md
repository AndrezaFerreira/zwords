# Regras de revisão do ZWords

Valem para a lista de palavras, o balão de tradução, o jogo e os decks. A revisão vai de 100 em 100 palavras, conferindo todas as regras. Toda proposta é trazida no chat antes de ser aplicada.

## A. Padrão do app

1. **Voz americana, escrita britânica.** O áudio é americano. A grafia é britânica: colour, favourite, theatre, programme, aeroplane, cancelled, pyjamas, smouldering. Terminações em -ize ficam (grafia de Oxford).
2. **Áudio em português:** voz Microsoft Antonio (pt-BR-AntonioNeural), 30% mais lenta.
3. **Sequência do áudio:** inglês, 3 s, português, 3 s.

## B. Tradução na tela e no áudio

4. **Primeira tradução certa e a mais usada no Brasil.** Corrigir sentido trocado, falso cognato, grafia de Portugal ou antiga, e frase longa no lugar de uma palavra.
5. **Dois sentidos bem diferentes:** o áudio fala os dois, com 3 s entre eles (can → poder, lata).
6. **Sentido do dia a dia que falta entra.** Exemplo: but → "exceto" ("Everyone came but me"). Ficam de fora sentidos técnicos, raros e de gíria. O sentido novo entra na tela, no áudio, no balão e ganha exemplo.
7. **Pronomes** na forma mais falada (it → isso, me → mim).
8. **Plurais** traduzidos no plural.
9. **Verbos com "se"** usam hífen: tornar-se, importar-se. No passado também: tornou-se.

## C. Contexto entre parênteses

10. **Mesma tradução para palavras diferentes** ganha contexto: role → "papel (função)", paper → "papel (folha)".
11. **Sentido que, sozinho, pode ser entendido de outro jeito** também ganha contexto, inclusive o 1º: sobre (assunto), embora (ir embora), chega (basta), troco (dinheiro), programa (TV).
    - Palavras de ligação e muito gerais (ser, só, bem, certo, mesmo…) ficam sem contexto.
    - O áudio nunca fala o que está entre parênteses.
    - No jogo, a peça mostra o contexto quando cabe (até 22 letras). Parênteses de pronúncia ("usar (juːz)") nunca aparecem na peça.

## D. Passados

12. **Simple past na 3ª pessoa do singular** (ate → comeu, were → foi/estava).
13. **Particípio como particípio** (eaten → comido, seen → visto, lit → acendido).
14. **Forma única** quando past e particípio são iguais (looked → olhou).
15. **Passado com outro sentido** fala os dois (drunk → bebeu, bêbado).
16. **Mesma palavra do presente:** o passado começa pela tradução do presente (live → morar, lived → morou).
    - Se o presente fala dois verbos, o passado também (play → jogar, tocar; played → jogou, tocou).
    - Se a base é substantivo, a base passa a falar o verbo também (water → água, regar; watered → regou).
17. **Tela igual ao áudio:** a linha do passado mostra os mesmos sentidos que o áudio fala, na mesma ordem. Conferir com pastcheck.js em cada revisão.
18. **Todo verbo irregular tem seus passados** logo depois dele (lead → led). Passados raros ficam de fora.

## E. Pronúncia

19. **Pronúncia ao lado da palavra** ("the /ðiː/"), na lista e no jogo.
20. **Duas pronúncias (heterônimos):** cada sentido vem depois da sua pronúncia: inglês 1, português 1, inglês 2, português 2 (bow: bəʊ arco · baʊ reverência).
    - No jogo, toca só a pronúncia do sentido da peça.
    - Quando só um sentido é falado, o áudio usa a pronúncia desse sentido (export "exportar" = ɪkˈspɔːt).
21. **Homófonos:** palavras de mesmo som mostram "soa como two (dois) · too (também)". Só pares que soam igual no inglês americano.

## F. Exemplos

22. **Um exemplo para cada sentido** (até 4), com frase curta (4 a 10 palavras), do dia a dia, sem nomes reais, marcas, lugares, religião ou política.
    - A frase usa a palavra exatamente como na lista (lost, não lose).
    - Palavra ou sentido sem exemplo: escrevemos o exemplo na revisão de 100 daquele trecho e trazemos no chat junto com as outras propostas.
23. **Tradução específica:** homework → "lição de casa", não "lição".
24. **Tradução coerente com o sentido:**
    - usa a palavra do sentido mostrado ("She did the dishes" seria "lavou a louça", então para "fez" use "She did her homework");
    - nenhuma outra palavra da frase dá a mesma tradução ("fair and just");
    - watch (filme, TV, jogo) é "assistir"; ocean é "oceano"; sea é "mar".
25. **Prints sem instrução:** trocar a tradução dos exemplos mostrados pela da extensão do navegador. Mexer só nesses.

## G. O que sai da lista

26. Nomes de pessoas, marcas, siglas, abreviações e prefixos.
27. Nacionalidades, povos, línguas, lugares, datas, planetas e interjeições. Meses e dias da semana ficam.
28. Palavras com erro de leitura e passados de palavras já removidas.
29. Nome de pessoa, lugar ou marca na tradução também sai ("véspera · Eva" → "véspera").
    - Exceções: palavras de religião e frutas ficam.

## H. Palavras novas (Friends e outras fontes)

30. **Conferir se já existe**, em qualquer grafia, antes de incluir. Nunca duplicar.
31. **Entra na grafia britânica.** A grafia americana de uma palavra que já está na lista não é palavra nova.
32. **Fica de fora:** grupo de pessoas, abreviações de palavras que já existem, sons, erros do roteiro e palavras estrangeiras.
33. **Entra pela frequência**, com pronúncia, áudio, balão, exemplo, "soa como" e tipo de palavra no jogo.
34. **The Big Bang Theory:** as palavras aprovadas de cada temporada vão para tools/pending_tbbt.tsv e entram todas de uma vez, com uma única remontagem, depois da última temporada.

## I. Controle

35. **Sempre trazer as propostas no chat** antes de aplicar.
36. **Depois de cada remoção**, conferir a palavra que entra no fim do trecho revisado.

---

### Notas técnicas
- Pronúncia na lista: depois de remontar os blocos, rodar `python3 tools/add_ear_ipa.py . ear` e `python3 tools/add_ear_ipa.py . ear_pt`.
- Heterônimos: tools/heteronyms.tsv (uma linha, duas pronúncias) e tools/heteronyms_split.tsv (linhas separadas).
- Homófonos: data/listen/homophones.json (chave `palavra`, `palavra|past` ou `palavra|plural`).
- Exemplos: data/listen/examples.json ({"chave": [["sentido", "frase", "tradução"], …]}).
- Passados com sentido que não é verbo: `EN_PAST_PT` no listen.js.
- Tipo de palavra no jogo: tools/game_pos_overrides.tsv.

## Pendente para a próxima reconstrução completa
- Ordem: 97 palavras com hífen entraram cedo demais (o medidor de frequência soma as partes: would-be foi para o nº 57). Mover pelo nível do English Vocabulary Profile (A1 → ~1.000, A2 → ~2.000, B1 → ~4.000, B2 → ~7.000, C1 → ~10.000, C2 → ~14.000) e as 10 da Big Bang Theory pela frequência da palavra inteira. Aprovado em 22/12. Não fazemos reconstrução só para isso: cada palavra é movida quando a revisão de 100 em 100 chegar na posição nova dela (would-be → nº 14.001, entre mucus e mulberry).
