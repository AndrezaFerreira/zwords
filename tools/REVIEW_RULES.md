# Regras de revisão do ZWords

Valem para a lista de palavras, o balão de tradução, o jogo e os decks. A revisão vai de 100 em 100 palavras, conferindo as regras nesta ordem.

## 1. A palavra deve estar na lista?
**Sai ou não entra:**
- nomes de pessoas, marcas, siglas, abreviações e prefixos (john, iPhone, USB, ad, anti, carbs, fyi);
- nacionalidades, línguas, lugares, datas, planetas e interjeições (brazilian, english, paris, 1990, mars, wow);
- sons (hmm, ugh) e palavras estrangeiras (voilà, amigo);
- palavras sobre pessoas: família e tipos de pessoa (grandma, teenager, lover);
- erros de leitura, erros de digitação e passados de palavras já removidas (tho, teh, googled);
- sentido da tradução que é nome: o sentido sai e a palavra fica (eve: "véspera · Eva" → "véspera").

**Ficam:** meses, dias da semana, palavras de religião, frutas e profissões (teacher, waitress).

## 2. Grafia britânica
- Só a grafia britânica é aceita: colour, aeroplane, cancelled, pyjamas, yoghurt, e **-ise** (organise, realise), como no Reino Unido e na Austrália.
- Palavra nova: primeiro converter para a forma britânica, depois conferir se essa forma já existe. Nunca duplicar (airplane → aeroplane, que já existe → não entra).

## 3. Posição na lista
- Ordem por frequência: as mais usadas primeiro.
- Palavras com hífen vão pela frequência da palavra inteira ou pelo nível do English Vocabulary Profile: A1 → nº 1.000, A2 → 2.000, B1 → 4.000, B2 → 7.000, C1 → 10.000, C2 → 14.000.

## 4. Pronúncia
- Aparece ao lado da palavra, na lista e no jogo ("the /ðiː/").
- Duas pronúncias: cada sentido vem depois da sua (bow: arco (bəʊ) · reverência (baʊ)). O áudio fala inglês 1, português 1, inglês 2, português 2. O jogo toca só a pronúncia do sentido da peça.
- Um sentido só: o áudio usa a pronúncia desse sentido (export "exportar" = ɪkˈspɔːt).

## 5. Homófonos
Palavras de mesmo som mostram "soa como two (dois) · too (também)". Só pares que soam igual no inglês americano.

## 6. Primeira tradução
A 1ª tradução é a mais usada no Brasil. Corrigir sentido trocado (could → poderia), falso cognato (actually → na verdade), grafia de Portugal ou antiga (facto → fato) e frase longa ou palavra pouco usada (say-so → autorização).

## 7. Sentidos
- Sentido do dia a dia que falta entra, com tela, áudio, balão e exemplo (but → "exceto").
- Sentidos técnicos, raros e de gíria ficam de fora.
- Sinônimos (mas · porém) ficam na tela, mas o áudio fala só o primeiro.
- **Teste da troca:** dois sentidos são diferentes quando não dá para trocar um pelo outro na frase do exemplo. "A festa **foi** ótima" não vira "a festa **era** ótima", então era e foi são sentidos diferentes. "Gosto de chá, **mas**/**porém** prefiro café" funciona com os dois, então mas e porém são sinônimos.
  - O teste é feito **nas duas direções**, cada uma na frase do próprio sentido. Could: "Você **poderia**/**podia** me ajudar?" funciona, mas "Quando criança, eu **podia**/**poderia** correr rápido" não funciona, então podia é um sentido diferente.
  - Nenhum sentido sai sem passar pelo teste nas duas frases. Na dúvida, o sentido fica.
- **Sentido de phrasal verb não conta.** Em toda revisão, conferir se algum sentido da tela, do áudio, dos cards ou dos exemplos só existe com uma partícula (team **up**, single **out**, point **out**, back **up**, hand **out**, water **down**). Esse sentido sai da palavra sozinha, em todas as páginas, e a frase verbal vai para `tools/pending_phrasal.tsv`, a lista do futuro jogo de phrasal verbs (não entra na página de frases verbais). Se a palavra só se usa com a partícula (singled, teamed), ela sai da lista. Preposição que só liga o verbo ao complemento (think **about**, care **about**, look **at**) não é phrasal verb e fica.

## 8. Forma das palavras
- Pronomes e artigos na forma mais falada (it → isso, these → esses · estes).
- Plurais no plural (men → homens).
- Verbos com "se" levam hífen, também no passado (tornar-se, tornou-se).

## 9. Contexto entre parênteses
- Quando a mesma tradução serve a palavras diferentes: role → "papel (função)", paper → "papel (folha)".
- Quando o sentido, sozinho, é ambíguo: embora (ir embora), troco (dinheiro).
- Palavras de ligação e muito gerais (ser, só, bem, mesmo) ficam sem contexto.
- No jogo, o contexto sempre aparece na peça.

## 10. Forma do passado
- Simple past na 3ª pessoa do singular (ate → comeu).
- Particípio como particípio (eaten → comido, lit → acendido).
- Verbo **regular** com past e particípio iguais: forma única (looked → olhou).
- Verbo **irregular** com past e particípio iguais: mostra os dois (made → fez · feito; said → disse · dito; found → encontrou · encontrado). Cada um tem seu exemplo. Se passar de 3 sentidos no áudio, decidir na revisão.
- Quando as regras 10 e 11 se juntam e passam de 3 formas, o passado mostra e fala todas (kept → manteve · mantido · guardou · continuou).

## 11. O passado acompanha o presente
- Começa pela tradução do presente (live → morar, lived → morou).
- Se o presente fala dois verbos, o passado também (played → jogou, tocou).
- Se a base é substantivo, a base também fala o verbo (water → água, regar).
- Passado com outro sentido fala os dois (drunk → bebido, bêbado).

## 12. Passados completos e tela igual ao áudio
- Todo verbo irregular tem seus passados logo depois dele, com as 3 formas quando são diferentes (go → went → gone; strive → strove → striven). Só saem passados regulares raros (jobbed).
- A linha do passado mostra exatamente o que o áudio fala, conjugado e na mesma ordem: "passado de go · foi", "passado de have · teve · tomou (refeição)". Conferir com pastcheck.js.

## 13. Áudio e cards do jogo
- Inglês com voz americana; português com a voz Microsoft Antonio (pt-BR-AntonioNeural), 30% mais lenta.
- Sequência: inglês, 3 s, português, 3 s. Entre dois sentidos, 3 s.
- Fala até 3 sentidos que passam no teste da troca (regra 7): saw → viu, entendeu, serra; was → era, foi, estava. Sinônimos não.
- Nunca fala o que está entre parênteses.
- Pronomes e artigos: uma forma só (a → um, my → meu, these → esses).
- **Cards do jogo:** o card principal mostra a 1ª tradução da tela com o contexto (regra 9). Cada sentido que passa no teste da troca vira card extra (`data/game/senses.json`, com o texto igual ao da tela). Sinônimo nunca vira card. Todo ajuste da lista (tela, contexto, sentidos, palavras que saem ou mudam de lugar) vale para o jogo no mesmo trecho de 50.
- **Todas as páginas:** cada ajuste vale para o app inteiro no mesmo trecho de 50: lista de palavras (tela, áudio, exemplos, homófonos), Falar, jogo (cards) e balão do Ouvir / Minhas palavras (dicionário: `python3 tools/sync_dict.py . ÚLTIMA` põe os sentidos revisados primeiro, na mesma ordem e com o mesmo contexto).

## 14. Um exemplo por sentido
- Até 4 exemplos por palavra, com frase curta (4 a 10 palavras), do dia a dia, sem nomes reais, marcas, lugares, religião ou política.
- A frase usa a palavra exatamente como na lista (lost, não lose).
- Sentido sem exemplo: escrever na revisão de 100 e trazer no chat.

## 15. Tradução do exemplo
- Específica: homework → "lição de casa", não "lição".
- Usa a palavra do sentido mostrado ("She did her homework" → "fez"), e nenhuma outra palavra da frase dá a mesma tradução.
- watch (filme, TV, jogo) é "assistir"; ocean é "oceano"; sea é "mar".
- Print sem instrução: trocar a tradução dos exemplos mostrados pela da extensão do navegador, só nesses.

## 16. Palavra nova entra completa
Passa por todas as regras acima: pronúncia, áudio em inglês e português, balão, exemplo para cada sentido, "soa como" e tipo de palavra no jogo.

---

## Anotações de trabalho
- Propostas sempre no chat antes de aplicar; respostas em português.
- Séries: as palavras aprovadas de cada temporada vão para uma lista de espera (ex.: tools/pending_tbbt.tsv) e entram todas de uma vez, depois da última temporada.
- Palavra fora do lugar: anotar e mover só quando a revisão chegar na posição nova dela.
- Remontagem mínima: mudança só de tela não refaz áudio; mudança de áudio refaz só o bloco daquele trecho.
- Depois de remover palavras, conferir a palavra que entra no fim do trecho revisado.

### Notas técnicas
- Pronúncia na lista: depois de remontar os blocos, rodar `python3 tools/add_ear_ipa.py . ear` e `python3 tools/add_ear_ipa.py . ear_pt`.
- Heterônimos: tools/heteronyms.tsv (uma linha, duas pronúncias) e tools/heteronyms_split.tsv (linhas separadas).
- Homófonos: data/listen/homophones.json (chave `palavra`, `palavra|past` ou `palavra|plural`).
- Exemplos: data/listen/examples.json ({"chave": [["sentido", "frase", "tradução"], …]}).
- Passados com sentido que não é verbo: `EN_PAST_PT` no listen.js.
- Tipo de palavra no jogo: tools/game_pos_overrides.tsv.

### Palavras para mover
- Ordem: 97 palavras com hífen entraram cedo demais (o medidor de frequência soma as partes: would-be foi para o nº 57). Mover pelo nível do English Vocabulary Profile (A1 → ~1.000, A2 → ~2.000, B1 → ~4.000, B2 → ~7.000, C1 → ~10.000, C2 → ~14.000) e as 10 da Big Bang Theory pela frequência da palavra inteira. Aprovado em 22/12. Feito em 22/12 (ver abaixo).
- **Palavras com hífen reordenadas (22/12):** todas as 150 foram conferidas. 114 que estavam cedo demais foram para a posição do nível (A2 → 2.000, B1 → 4.000, B2 → 7.000, C1 → 10.000, C2 → 14.000; fora do EVP: conhecidas → 10.000, raras → 14.000). As 9 que tinham saído voltaram (make-up, part-time, long-time, well-being, well-off, made-up, day-to-day, would-be, say-so). Saíram de vez: hi-tech (duplicata de high-tech), lying-in, bow-wow, goose-step, four-dimensional, fire-eater. Ferramenta: `reorder.py` (no rascunho) move os pedaços de áudio já gravados, sem gravar nada.
- Cards do jogo das palavras 1 a 291 conferidos com a regra 13 (22/12).
- **Jogo:** guarda a palavra onde a pessoa parou (cursorWord) e a procura quando a lista muda, então reordenar ou tirar palavras não pula nada. Depois de mudar a ordem, atualizar as posições de `data/game/senses.json` (primeira posição de cada palavra). Em 22/12 o jogo foi zerado para todos (a lista de estudo ficou).
- **Mudar de posição daqui para frente:** usar `reorder.py` (mover) ou `remove_row.py` (tirar), numa passada só por trecho.
- **Áudio reconstruído do zero (22/12):** todos os blocos (81 em inglês, 17 em inglês + português) saem direto das gravações de cada palavra, com uma única compressão (AAC 32 kb/s), o que tirou a voz "rouca". O português vai até o nº 8.500. Ferramenta: `build_clean.py` (no rascunho).
- **Cópias sem compressão:** cada bloco tem uma cópia FLAC em `tts/masters/ear` e `tts/masters/ear_pt` (rascunho). `splice_pt.py`, `remove_row.py` e `reorder.py` leem dessas cópias e comprimem uma vez só. Depois de instalar o resultado de `remove_row.py` ou `reorder.py`, copiar também os `.flac` de `shift/` para `masters/`. Se o rascunho for apagado, rodar `build_clean.py` de novo (~25 min).
- **Sair quando a revisão chegar (regra 1):** youse (nº ~26.960, gíria de dialeto, "vocês") e jai (nº ~11.240, traduzida como "jai").
- **Grafia britânica quando a revisão chegar (regra 2):** traveled → travelled (nº ~1.097).
- **Frases verbais (23/12):** team up, back up, single out, water down, hand out, black out, care for, run away, go away, walk away, get away, turn back e clear up estão em `tools/pending_phrasal.tsv`, com definição e exemplo, para o futuro jogo de phrasal verbs. Os cards que tinham entrado na página de frases verbais foram retirados.
- **Removidas na revisão de 22/12:** singled e teamed (só se usam em "single out" e "team up", phrasal verbs); fronted (passado raro; o verbo front saiu da tela); accounted (só se usa em "account for", phrasal verb). totaled virou totalled; modeled virou modelled. mom saiu (grafia americana; mum subiu para a posição dele) e os exemplos usam mum. dogged (passado de dog) saiu: o dog não tem verbo. per cent entrou separado, grafia britânica (única exceção com espaço). practiced saiu (grafia americana): practise (praticar) e practised subiram para logo depois de practice, que ficou só com prática · treino. mined saiu (o mine não tem verbo). figure out foi para a lista de phrasal verbs. eyed saiu (o eye não tem verbo). weighted saiu (não é passado de pesar; weight perdeu "pesar", que é weigh). rock ficou sem card de música (rock = rock entregaria a resposta no jogo). leveled virou levelled (grafia britânica).
- Tela do passado: depois de mudar o áudio de um passado (pt_say_two.tsv, `palavra|past`), rodar `node tools/past_display.js .` para a linha do passado acompanhar o áudio.
- Grafia -ise: 37 palavras -ize já tinham a forma -ise na lista (optimize/optimise, baptize/baptise…). Ficaram como estão e saem quando a revisão chegar nelas (lista em tools/ise_dups.txt).
- Remontagem de um trecho: `python3 splice_pt.py REPO PARTE A B` (na pasta tts) refaz só as palavras A a B do bloco em português e mantém o resto (segundos, em vez de ~75 min).

- **PDF vocabulary_pt_colorido (23/12):** 1.901 palavras que faltavam foram aprovadas. making (nº 249), trying (nº 298) e thinking (nº 506) já entraram; as outras 1.898 estão em tools/pending_pdf.tsv, na posição de frequência, e entram quando a revisão chegar nelas (tradução nossa, grafia britânica, sem duplicar).
- **Palavra nova no meio da lista:** acrescentar em data/game/added.json (próximo número) e subir ADDED_VERSION em game.js. Quem já passou daquela posição recebe a palavra na fila das próximas fases.
- Saíram da lista na revisão com agentes: ad banded barred centred gifted gunned jacked spirited stocked structured 
- license (americana) saiu porque licence já está na lista; licensed saiu junto, porque a base licence não tem verbo na tela.
- Saíram da lista na revisão com agentes: adventured concreted flowered geared license licensed loosed math outputted petted piloted quitted telephoned wetted 
- Saíram da lista na revisão com agentes: blasted broadcasted disordered gloried grassed looped mortgaged occasioned petitioned polled quested railroad revenged segmented toyed twinned 

## Análise de sentidos (vale desde a palavra 1)
Para cada palavra, antes das outras regras:
1. Identificar a palavra em inglês.
2. Listar todas as classes gramaticais possíveis (substantivo, verbo, adjetivo, advérbio, preposição, conjunção…).
3. Listar todos os sentidos de cada classe, sem descartar nenhum sentido relevante.
4. Analisar a frase completa de cada exemplo.
5. Identificar a classe gramatical no contexto.
6. Identificar o sentido contextual.
7. Fazer o semantic matching: "Verbo (contexto): declarar (informar)".
8. Validar: substituir na frase em português e conferir se o sentido e a intenção se mantêm ("Please state your name." = "Por favor, informe seu nome."). Se não, corrigir a frase.
- Sentido novo do dia a dia que falha no teste da troca vira tudo: tela, áudio, card, exemplo.
- A mesma palavra em português com dois sentidos diferentes conta como dois sentidos: estado (condição) · estado (unidade política).
- Bloco do jogo: "sentido principal (contexto)". Quando a palavra tem dois ou mais blocos, todos os sentidos da tela levam contexto entre parênteses. O áudio não fala o contexto.
- No jogo, quando os blocos dão match, o app fala o inglês e, em seguida, o português daquele bloco.
- Particípios com forma britânica e americana (got / gotten, proved / proven): os dois ficam na lista, com a mesma tradução.
- **Áudio de todas as palavras:** toda palavra e todo bloco do jogo precisa ter áudio em inglês e em português. Se uma palavra que já existe ou que for criada não tiver áudio, gerar o áudio (inglês: `gen_all.py`; português do jogo: `game_pt.py`, que gera o que faltar). Gerar aos poucos: a cada rodada de 100 palavras, gera-se o áudio que faltar até a última palavra revisada.
- **Jogadores que já passaram da palavra:** palavras novas entram pela fila (data/game/added.json) e sentidos novos também (data/game/new_senses.json, gerado a cada rodada por `new_senses.py`). Ninguém perde palavra nem sentido novo.


## Famílias: grupo Verbo
- Todas as inflexões do verbo, sempre na mesma ordem: -s (3ª pessoa) · -ing · passado · particípio (runs · running · ran · run).
- Só as que existem de verdade, sem inventar. Passado e particípio britânico e americano ficam juntos.
- `tools/verb_inflections.py` completa o -s e o -ing com o português do próprio verbo; o -s de verbos com duas pronúncias (records, lives) é gravado com o som do verbo.
- Título da família: um sentido só, o principal, com a cor da classe dele. Os outros sentidos da mesma palavra vão para o grupo da classe deles (work: título "trabalhar"; "work = trabalho" em Substantivos). `tools/family_title_split.py` faz isso.
- Quando o título não é verbo, o grupo Verbo começa pelo próprio verbo (book = reservar · books · booking · booked).
- Título com um termo só. Um sentido realmente diferente da mesma palavra fica embaixo, em cinza, só no lado português (take: "pegar", cinza "levar"); sinônimo sai (think: só "pensar"). Dentro dos grupos fica só o sentido principal (pega · pegando · pegou · pegado). Sem o rótulo "português/inglês". `tools/family_title_sub.py` faz isso.

## Passados raros e palavras em -ed
- Passado raro fica (decisão da dona). Um passado sai só se a base não tem verbo na tela (dogged), se só existe dentro de phrasal verb (singled), se a tradução é quebrada ou se é grafia americana.
- Nem toda palavra em -ed é forma verbal: o uso real decide. Se o uso do dia a dia é adjetivo (tired = cansado, bearded = barbudo, crooked = torto, anguished = angustiado), o sentido de adjetivo vem primeiro, a classe é adjetivo e o exemplo mostra esse uso. O passado fica depois só se também for comum. Adjetivo em -ed cuja base não tem verbo (bearded, anguished) não sai da lista.
- Aplicado em 25/12 nas 4.837 palavras em -ed (dois revisores): 86 viraram só adjetivo, 190 adjetivo primeiro com o passado depois ("cansado · cansou (passado de tire)"), 180 passados ganharam o adjetivo ("passado de cook · cozinhou · cozido"), 29 saíram da fila de remoção e 27 adjetivos voltam na próxima reorganização.

## Famílias acompanham a lista
- Quando lista e família discordam, a lista vale (passou pelos dois revisores); a família mantém o formato dela (título com um termo, sentido diferente em cinza, só o sentido principal nos grupos).
- Sentido novo do título: mesma classe e realmente diferente vai em cinza; outra classe vai para o grupo dela (só o primeiro de cada classe); sinônimo não entra. Os sentidos diferentes são os blocos do jogo.
- Saem das famílias só nomes, nacionalidades e grafia americana. Phrasal verbs e passados de base sem verbo ficam.
- Palavras na fila (sair ou entrar na lista) esperam a reorganização, junto com a lista.
- Família fala só inglês ao tocar.
- Vale para as palavras já revisadas; a cada rodada, `tools/sync_families.py REPO INÍCIO FIM` roda junto (já está no passo de cada rodada).
- Rótulo de família nunca mostra pronúncia: "casa (haʊs)" fica "casa". O áudio de cada sentido continua certo (house substantivo /haʊs/, verbo /haʊz/).
- Harmonia nas famílias: o português do título e das derivadas usa a mesma raiz quando existe um sinônimo de mesmo sentido (similar = semelhante → similarity = semelhança; aware = consciente → awareness = consciência). Nunca troca por outro sentido (please = por favor fica). Se o título é a palavra muito mais comum (win = ganhar), ajusta a derivada (winner = ganhador). Quando a palavra já foi revisada na lista, a troca vale na lista também (tela, áudio, exemplo, bloco).

## Conferência das famílias em cada rodada
- Em toda rodada de revisão das palavras, os revisores conferem também a família de cada palavra (harmonia, membros, grupos, título e linha cinza, grupo Verbo), palavra por palavra.
- Toda troca vale para o app inteiro: lista, áudio, exemplos, blocos do jogo, Falar, dicionário do balão e famílias.
- Auditoria completa das 2.549 famílias feita em 26/12 (2 revisores + juiz): 438 famílias corrigidas; as trocas de tradução das palavras já revisadas foram levadas para a lista (190 palavras).
- Palavras salvas (rádio, vídeo, microfone, livros): guardam só a frase ouvida e a tradução da frase. O sentido da palavra naquela frase não é salvo: é calculado na hora, com o dicionário atual, ao abrir a ficha ou a revisão.
- Passados: cada forma mostra o mesmo contexto do sentido da base ("fazer (criar, preparar)" → "fez (criar, preparar)"). O contexto próprio do passado, se houver, tem prioridade. Só na tela; o áudio não fala contexto.
- Exemplos: a palavra fica destacada também nas formas regulares (makes, making, tries, stopped).
- Contexto alinhado na família inteira: o contexto de um sentido é o mesmo em todas as palavras da família (base, passados, formas do Verbo e derivadas). A lista é a referência; build_families alinha sozinho as famílias até a última palavra revisada (tools/reviewed_upto.txt). Formas do Verbo que não estão na lista (faz, sabe, está) herdam o contexto do sentido do verbo principal.
- Se um passado traz um verbo que a base não tem (blacked = enegreceu, base "preto"), é desalinhamento: a base precisa ganhar o verbo, ou o passado sai.
- Famílias: uma família vale a partir de 2 palavras (título + 1). Plurais irregulares (men) entram em Substantivos da família do singular.

- Mesma escrita de um passado de outro verbo (found = fundar × found = passado de find) não conta como já ter família: a palavra base ganha a sua própria família.

## Prefixo de negação (un-, in-, im-, il-, ir-, dis-, non-)
- Quando a palavra é a negação da base, a tradução usa o oposto da tradução da base, se ele existe e é usado em português: unsure = incerto (sure = certo), unhappy = infeliz, unable = incapaz, insanity = insanidade (sanity = sanidade).
- Se o oposto não existe ou não se usa, fica a tradução natural: unlucky = azarado, unwell = indisposto, disgrace = vergonha (desgraça é falso amigo).
- Palavras que só parecem ter prefixo não entram na regra: instead, income, disease, invest.
- Checagem: tools/check_negatives.py lista as palavras com prefixo cuja tradução não usa a raiz da base; cada uma é decidida por um revisor. As já decididas ficam em tools/negatives_ok.txt.

## Harmonia das famílias: checagem automática
- tools/check_harmony.py confere todas as famílias, palavra por palavra: lista toda palavra derivada (Substantivos, Adjetivos, Advérbios, Prefixos) cuja tradução não tem raiz em comum com o título nem com as outras palavras da família.
- Cada palavra listada é decidida por dois revisores (e um juiz quando discordam): troca para a forma de mesma raiz quando ela existe com o mesmo sentido e é usada de verdade (sure = certo → unsure = incerto); mantém quando a palavra diferente é a certa (light = luz, lighter = isqueiro).
- As palavras mantidas ficam em tools/harmony_ok.txt; a checagem só volta a avisar sobre palavras novas ou mudadas.
- Roda em toda rodada de revisão e de famílias. Os revisores recebem as palavras apontadas da rodada e decidem cada uma.

## Forma do verbo que também é adjetivo ou substantivo
Uma forma do verbo que, na lista, tem outra classe (trying = difícil, adjetivo; working = de trabalho; left = esquerda) também aparece na família, no grupo da sua classe e com o sentido principal. Assim a cor da palavra no card sempre tem um grupo da mesma cor embaixo. O build_families.py faz isso sozinho a cada rodada, só para as palavras já revisadas.
