// Is somebody unhappy with what Wingman just did, or glad about it, or do they wish it could do more? Read from their own words by code, without
// a model, in English, German, Spanish, French, Italian and Portuguese. It would rather miss a sign than see one that isn't there: people are
// angry at trains, bosses and the weather too. So strong words count only when they are said to Wingman, or are all that was said right
// after it did something.

/** What the taps under an answer say: it is wrong, too long, nothing happened, it is something else than asked, or it took too long. */
export const WHYS = ["wrong", "long", "undone", "other", "slow"] as const;
export type Why = typeof WHYS[number];
export interface Sense { sign: "wrong" | "upset" | "love" | "wish" | "never" | "about"; why?: Why;
  /** 1: a little. 2: it was not right. 3: they are annoyed. 4: they have had enough. */
  weight: number;
  /** That was all they said. Else there is more in it, usually what to do instead. */
  pure: boolean;
  /** For a wish: what it should do. */
  what?: string }
/** What there was before they said it. */
export interface Before { /** Wingman answered or did something within the last ten minutes. */ fresh: boolean; /** Its last answer was a long one. */ long?: boolean; /** Its last answer ended with a question, so "exactly" is an answer. */ asked?: boolean }

export const flat = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/ß/g, "ss").replace(/[’‘`´]/g, "'").replace(/\s+/g, " ").trim();
/** People leave the apostrophe out when they type fast. */
const typed = (s: string) => s.replace(/\b(that|it|what|there)s(?= )/g, "$1's").replace(/\b(did|does|is|was|do|are|were|has|have|would|could|should)nt\b/g, "$1n't").replace(/\b(?:can)t\b/g, "can't").replace(/\bwont\b/g, "won't").replace(/\b(you)(re|ve|ll)\b/g, "$1'$2").replace(/\bi(m|ve)\b/g, "i'$1");
const any = (...l: string[]) => `(?:${l.join("|")})`;

/** What people put in front: "no, dude, that's wrong". */
const LEAD = new RegExp(`^${any("no+", "nope", "nah", "ugh+", "argh+", "omg", "bro", "bruh", "dude", "man", "hey", "ok", "okay", "hm+", "um+", "uh+", "well", "but", "and", "wait", "come on", "seriously", "wow", "great", "again", "wingman", "please", "honestly", "sorry", "yeah",
  "nein", "ne", "hallo", "aber", "also", "mann", "alter", "na toll", "oh", "ey", "bitte", "pero", "oye", "bueno", "tio", "mais", "bon", "non", "allez", "ma", "allora", "dai", "mas", "nao", "cara", "poxa")}\\b[,.!? ]*`);
/** Words to be sent to or written for somebody else, or about a text: nothing in them is about Wingman. */
const FOR_OTHERS = /^(?:(?:please|can you|could you|hey|ok|okay|wingman)[, ]+)*(?:write|text|tell|send|say|reply|answer|translate|type|post|tweet|dictate|email|e-mail|message|draft|spell|read|remind|remember|search|google|play|add|schreib\w*|sag\w*|antworte|ubersetz\w*|escrib\w*|dile|envia\w*|traduce|responde|ecris|dis|envoie|traduis|reponds|scrivi|di'|manda|traduci|rispondi|escreva|diga|envie|traduza|responda)\b/;
/** Here the thought ends, or something follows that belongs to it. "That's wrong what they did" is about them. */
const END = "(?=$|[,.!?;:]| -| (?:again|at all|now|and|but|it|you|i|the (?:right|other|real|first|second)|so|schon wieder|wieder|aber|sondern|es|du|pero|es|otra vez|mais|encore|ma|ancora|mas|de novo)\\b)";
const VERY = "(?:(?:so|just|really|very|completely|totally|all|absolutely|actually|simply|plain|still|kinda|pretty|always|fucking|freaking|bloody|damn|also|literally) )*", SEHR = "(?:(?:so|echt|wirklich|total|einfach|doch|ja|leider|schon wieder|immer noch|wieder|mal wieder|ganz|vollig|komplett|absolut|einfach nur|nur|halt|ziemlich|richtig) )*", MUY = "(?:(?:muy|tan|completamente|totalmente|realmente|simplemente|otra vez|de verdad|bastante|todo) )*", TRES = "(?:(?:tres|trop|vraiment|completement|totalement|tellement|encore|toujours|carrement|juste|si|tout) )*", MOLTO = "(?:(?:molto|cosi|davvero|proprio|completamente|totalmente|ancora|veramente|troppo) )*", MUITO = "(?:(?:muito|tao|completamente|totalmente|realmente|mesmo|ainda|bem|todo|toda) )*";
const IT = "(?:that|this|it|that answer|the answer|your answer)", THAT = `${IT}(?:'s| is| was| wasn't| isn't)`;

type Line = [Why, RegExp, /** Only after a long answer: a drive can be too long as well. */ boolean?];
const start = (s: string) => new RegExp(`^${s}${END}`);
const WRONG: Line[] = [
  ["wrong", start(any(`${THAT} ${VERY}(?:wrong|incorrect|false|made up|not (?:right|true|correct)|nonsense|bullshit)`, `${IT} (?:isn't|wasn't|is not|was not) ${VERY}(?:right|true|correct)`, `you(?:'re| are| were) ${VERY}(?:wrong|mistaken)`, "you (?:got|did) (?:it|that|this) (?:all )?wrong", "wrong(?: answer| one)?", "you made (?:that|this|it) up"))],
  ["other", start(any(`(?:${THAT} (?:not )?|not )(?:what i|how i) (?:asked|meant|wanted|said|had in mind)(?: (?:you )?for| you to do)?`, `${IT}(?: is|'s) not it`, "i (?:didn't|did not|never) (?:ask|asked|mean|meant|want|wanted|say|said) (?:you )?(?:for |to do )?(?:that|this|it)", `${IT} (?:doesn't|does not|didn't) (?:help|answer (?:it|that|my question))(?: me)?`, "you (?:didn't|did not) (?:do|answer|give me) what i (?:asked|said|wanted)(?: (?:for|you to do))?", "(?:that(?:'s| is| was) |this is )?not (?:very |really )?helpful", "you (?:(?:misunderstood|misheard)(?: me)?|didn't (?:get|understand) (?:me|it|that|what i))"))],
  ["undone", start(any("you (?:didn't|did not|never|forgot to|still haven't|haven't) (?:(?:do|did|done|finish\\w*|send|sent|set|add|added|save|saved|open|opened|make|made|play|played) )(?:it|that|this|anything|any of it|them)", `(?:it|that|this) (?:didn't|did not|doesn't|does not|still doesn't|never) ${VERY}(?:work|worked|happen|happened|help)`, "you forgot (?:it|that|the|to|about|my)\\b.*", "why (?:didn't|haven't) you (?:do|done|send|sent|finish|finished|save|saved|add|added)\\b.*", "nothing (?:happened|happens|changed|is happening)", `(?:it|that)(?:'s| is) still not (?:done|there|working|fixed|right)`, "you said (?:it was|it's|you) (?:done|did it|did)"))],
  ["long", start(any(`(?:${THAT}|way|far) ${VERY}(?:way |far |much )?too (?:long|much text|wordy|many words)`, "too (?:long|much text|many words|wordy)")), true], ["long", start(any("you talk (?:way |far )?too much", "(?:stop|quit) (?:talking|writing|explaining) so much", "(?:your|the) (?:answers|replies) are (?:way |far |much )?too long", "get to the point"))],
  ["slow", start(any(`you(?:'re| are) ${VERY}(?:too |way too )?slow`, "(?:that|this|it) (?:took|takes|is taking|'s taking) (?:forever|ages|way too long|too long|so long)", "why are you so slow", "why (?:does|did) (?:it|that|this) take so long"))],
  // German
  ["wrong", start(any(`(?:das|es|die antwort|deine antwort) (?:ist|war) ${SEHR}(?:falsch|quatsch|unsinn|blodsinn|nicht (?:richtig|korrekt|wahr))`, `(?:das|es) stimmt ${SEHR}nicht`, `das ist ${SEHR}nicht richtig`, "falsch(?:e antwort)?", "du (?:liegst|liegst da) falsch", "das hast du (?:dir )?(?:erfunden|ausgedacht)"))],
  ["other", start(any("(?:so )?(?:das |so )?(?:hab|habe|wollte|meinte) ich (?:das |es )?(?:so )?(?:doch |gar |uberhaupt )?nicht(?: (?:gemeint|gesagt|gewollt|gefragt))?", "ich (?:hab|habe|wollte|meinte) (?:das|was) (?:anderes|gar nicht|nicht)(?: (?:gemeint|gesagt|gewollt|gefragt))?", "darum (?:hab|habe) ich nicht gebeten", "du hast (?:mich|das) (?:falsch|nicht) verstanden"))],
  ["undone", start(any(`(?:das|es) (?:hat|geht|funktioniert|klappt) ${SEHR}nicht(?: (?:geklappt|funktioniert|gegangen))?`, "du hast (?:es|das) (?:gar |immer noch |noch )?nicht (?:gemacht|erledigt|getan|geschickt|gespeichert)", "(?:es ist |da ist )?(?:gar )?nichts passiert", "(?:es )?passiert (?:gar )?nichts"))],
  ["long", start("(?:das (?:ist|war) )?(?:viel |echt |einfach )*zu (?:lang|viel text)"), true], ["long", start(any("du redest (?:echt |einfach )?zu viel", "komm (?:bitte )?(?:auf den|zum) punkt", "deine antworten sind (?:viel )?zu lang"))],
  ["slow", start(any(`du bist ${SEHR}(?:viel )?(?:zu )?langsam`, "(?:das|es) (?:dauert|hat) (?:ja |echt )?(?:ewig|viel zu lange?|zu lange?)(?: gedauert)?", "warum dauert das so lange?"))],
  // Spanish
  ["wrong", start(any(`(?:eso|esto) (?:esta|es) ${MUY}(?:mal|incorrecto|equivocado|falso|mentira)`, `(?:eso|esto) no (?:es|esta) ${MUY}(?:cierto|correcto|verdad|bien)`, "(?:te equivocas|te has equivocado|te equivocaste|estas equivocado)", "(?:respuesta )?incorrect[oa]", "te lo (?:has inventado|inventaste)"))],
  ["other", start(any("(?:eso |esto )?no (?:es|era) lo que (?:te )?(?:he )?(?:pedi|pedido|queria|dije|dicho|pregunte)", "(?:yo )?no (?:te )?(?:he )?(?:pedi|pedido|dije|dicho) eso", "no me (?:has entendido|entendiste)"))],
  ["undone", start(any("(?:eso |esto )?no (?:ha )?(?:funciono|funciona|funcionado)", "no lo (?:hiciste|has hecho|has enviado|enviaste|guardaste|has guardado)", "no (?:ha pasado|paso|pasa) nada"))],
  ["long", start("(?:eso |esto )?(?:es |esta )?demasiad[oa] (?:larg[oa]|texto)"), true], ["long", start("hablas demasiado")], ["slow", start(any(`eres ${MUY}(?:demasiado )?lent[oa]`, "(?:eso |esto )?(?:tarda|tardas|tardaste|has tardado) (?:mucho|demasiado|una eternidad|un monton)"))],
  // French
  ["wrong", start(any(`(?:c'est|c'etait) ${TRES}(?:faux|incorrect|n'importe quoi|pas (?:bon|juste|correct|vrai))`, `ce n'(?:est|etait) pas ${TRES}(?:bon|juste|correct|vrai)`, "tu (?:te trompes|t'es trompe|as tort)", "mauvaise reponse", "tu l'as invente"))],
  ["other", start(any("(?:c'est|c'etait|ce n'est|ce n'etait) pas (?:ce que (?:j'ai|je t'ai|je) (?:demande|dit|voulais|voulu|veux)|ca(?: que je (?:voulais|demande))?)", "(?:je n'ai|j'ai) pas (?:demande|dit|voulu) ca", "tu (?:m'as|n'as) (?:mal compris|pas compris|rien compris)"))],
  ["undone", start(any("ca (?:ne |n')?(?:marche|fonctionne|a) (?:toujours |encore |vraiment )?pas(?: (?:marche|fonctionne))?", "tu (?:ne )?l'as pas (?:fait|envoye|enregistre)", "(?:il )?(?:ne )?(?:rien ne )?(?:s'est|se) (?:rien )?passe(?: rien)?", "rien ne (?:s'est passe|se passe)"))],
  ["long", start("(?:c'est )?(?:beaucoup |bien )?trop (?:long|de texte)"), true], ["long", start("tu parles trop")], ["slow", start(any(`(?:tu es|t'es) ${TRES}lente?`, "c'est (?:trop|tellement|vraiment) lent", "ca (?:prend|a pris) (?:trop de temps|une eternite|trop longtemps)"))],
  // Italian
  ["wrong", start(any(`(?:(?:questo|quello|quella risposta) )?(?:e|era) ${MOLTO}sbagliat[oa]`, `(?:questo |quello )?non (?:e|era) ${MOLTO}(?:giusto|corretto|vero|esatto)`, "(?:ti sbagli|hai sbagliato|risposta sbagliata)", "te lo sei inventato"))],
  ["other", start(any("(?:questo |quello )?non (?:e|era) (?:quello|cio) che (?:ho|avevo|volevo|intendevo)(?: (?:chiesto|detto))?", "non (?:ti )?ho chiesto (?:questo|quello)", "non (?:mi )?hai capito"))],
  ["undone", start(any("(?:questo )?non (?:ha funzionato|funziona)", "non l'hai (?:fatto|mandato|salvato)", "non (?:e successo|succede) (?:niente|nulla)"))],
  ["long", start("(?:e )?troppo (?:lung[oa]|testo)"), true], ["long", start("parli troppo")], ["slow", start(any(`sei ${MOLTO}lent[oa]`, "(?:ci (?:metti|hai messo)|ci vuole) (?:troppo|una vita|un'eternita)"))],
  // Portuguese
  ["wrong", start(any(`(?:isso|isto) (?:esta|ta|e) ${MUITO}(?:errad[oa]|incorreto|mentira|falso)`, `(?:isso|isto) nao (?:esta|ta|e) ${MUITO}(?:certo|correto|verdade)`, "(?:voce|tu|vc) (?:errou|esta errado|ta errado|se enganou)", "resposta errada", "voce inventou isso"))],
  ["other", start(any("(?:isso |isto )?nao (?:e|foi|era) (?:isso|o que) ?(?:que )?(?:eu )?(?:pedi|queria|disse|quis dizer|perguntei)?", "(?:eu )?nao pedi isso", "voce nao me entendeu"))],
  ["undone", start(any("(?:isso )?nao (?:funcionou|funciona|deu certo)", "(?:voce |vc )?nao (?:fez|enviou|salvou)(?: (?:isso|nada))?", "nao aconteceu nada"))],
  ["long", start(any("(?:isso )?(?:esta |ta |e |ficou )?(?:muito long[oa]|long[oa] demais|muito texto)")), true], ["long", start("(?:voce |vc )?fala demais")], ["slow", start(any(`(?:voce|vc) e ${MUITO}lent[oa]`, "(?:isso )?(?:demora|demorou) (?:demais|muito|uma eternidade)"))],
];

/** Said to Wingman, whatever happened before. */
const AT_IT = [
  start(any(`you(?:'re| are| were) ${VERY}(?:such )?(?:a |an |the )?${VERY}(?:useless|stupid|dumb|terrible|awful|horrible|annoying|idiot|moron|hopeless|worst|garbage|trash|joke|pathetic|incompetent|frustrating|clueless|bad at (?:this|that|your job))`, `(?:i|we) ${VERY}(?:hate|can't stand) (?:you|this app|talking to you|using you)`, "(?:fuck|screw|damn) you", "(?:this app|wingman) (?:really |just |totally )?sucks", "(?:stop it,? )?you (?:idiot|moron)", "shut (?:the fuck )?up", "you (?:suck|piss me off|annoy me|drive me crazy|are driving me crazy|keep (?:doing|getting|making|asking|forgetting|ignoring|saying)\\b.*|never (?:listen|learn|remember|get (?:it|this|that|anything) right)|always (?:get|do) (?:it|this|that) wrong|don't listen|ruined (?:it|everything))")),
  start(any(`(?:du|ihr) (?:bist|nervst|gehst mir|kannst|machst|verstehst|horst)(?:$| ${SEHR}(?:mich|(?:auf die|auf den) (?:nerven|sack|geist)|ein(?:e)? (?:idiot|katastrophe|witz|trottel)|nutzlos|dumm|blod|bescheuert|schlecht|unbrauchbar|nervig|unfahig|(?:gar )?nichts|nie zu|(?:der|das) letzte))`, "halt (?:die klappe|den mund|die fresse)", "ich hasse (?:dich|diese app)")),
  start(any(`eres ${MUY}(?:un |una |el |la )?${MUY}(?:inutil|tont[oa]|estupid[oa]|idiota|imbecil|malisim[oa]|desastre|basura|pesad[oa]|peor)`, "no sirves (?:para|de) nada", "(?:me tienes|estoy) hart[oa] de ti", "callate", "te odio", "nunca (?:me escuchas|me entiendes|aciertas)")),
  start(any(`(?:tu es|t'es) ${TRES}(?:un |une |le |la )?${TRES}(?:nul(?:le)?|inutile|stupide|bete|idiote?|con(?:ne)?|enervante?|penible|catastrophe|pire)`, "tu (?:ne )?(?:sers|comprends) (?:vraiment )?(?:a )?rien", "tu m'(?:enerves|agaces|emmerdes|ecoutes jamais)", "(?:ferme-la|la ferme|ta gueule)", "je te (?:hais|deteste)")),
  start(any(`sei ${MOLTO}(?:un |una |il |la )?${MOLTO}(?:inutile|stupid[oa]|scem[oa]|idiota|pessim[oa]|disastro|peggiore|insopportabile)`, "non (?:servi|capisci) (?:a )?(?:niente|nulla)", "mi hai (?:stufato|rotto|stancato)", "(?:sta zitto|stai zitto|zitto)", "ti odio")),
  start(any(`(?:voce|vc|tu) (?:e|es) ${MUITO}(?:um |uma |o |a )?${MUITO}(?:inutil|burr[oa]|idiota|estupid[oa]|pessim[oa]|horrivel|desastre|pior|irritante)`, "(?:voce|vc) nao (?:serve pra|serve para|entende|presta)(?: nada)?", "cala a boca", "(?:estou|to) (?:fart[oa]|cansad[oa]) de (?:voce|vc)", "te odeio")),
];
/** How often do I have to, I told you already, I'll do it myself. */
const AGAIN_AND = [
  start(any("how many times (?:do i|must i|have i|should i|did i)\\b.*", `i(?:'ve| have)? (?:already|just) (?:told|said|asked|explained)(?: you)?\\b.*`, "i(?:'ve| have)? (?:told|asked) you (?:this |that )?(?:already|before|twice|(?:two|three|four|five|ten|a (?:hundred|thousand|million)|\\d+) times)", "why (?:can't|won't|don't|do) you (?:just|ever|never|always|listen)\\b.*", "(?:fine|whatever|forget it|never ?mind)?[, .]*i(?:'ll| will| can)(?: just)? do (?:it|that|this) (?:myself|on my own)", "(?:i give up|i'm done(?: with (?:this|you))?|this is hopeless)")),
  start(any("wie oft (?:muss|soll|noch)\\b.*", `(?:das )?(?:hab|habe) ich (?:dir )?(?:das )?(?:doch |jetzt )?schon (?:\\w+ )?(?:gesagt|erklart|gefragt)`, "ich (?:hab|habe) (?:dir |es dir |dir das )?(?:doch )?schon (?:\\w+ )?(?:gesagt|erklart|gefragt)", "(?:dann )?mach(?:e)? ich(?:'s| es)? (?:halt |eben |dann )?(?:selbst|selber|alleine?)", "ich mach(?:e)?(?:'s| es| das) (?:halt |eben |dann |lieber )?(?:selbst|selber|alleine?)", "ich gebe? auf")),
  start(any("(?:cuantas veces)\\b.*", "ya te (?:lo )?(?:dije|he dicho|pedi|he pedido)\\b.*", "(?:ya )?lo (?:hago|hare) yo(?: mism[oa])?", "me rindo")),
  start(any("combien de fois\\b.*", "je (?:te )?l'ai deja (?:dit|demande)", "je t'ai deja (?:dit|demande|explique)\\b.*", "je (?:vais le faire|le fais|le ferai) (?:moi-meme|moi meme|tout seul|toute seule)", "(?:j'abandonne|laisse tomber,? je)\\b.*")),
  start(any("quante volte\\b.*", "te l'ho gia (?:detto|chiesto)", "ti ho gia (?:detto|chiesto)\\b.*", "(?:lo )?facci[oa](?: io| da sol[oa]| io da sol[oa])", "mi arrendo")),
  start(any("quantas vezes\\b.*", "(?:eu )?ja (?:te )?(?:disse|falei|pedi)\\b.*", "(?:deixa(?: que)? )?eu (?:mesm[oa] )?(?:faco|vou fazer)(?: sozinh[oa]| (?:isso )?eu mesm[oa])?", "desisto")),
];
/** Strong words without anybody they are said to. They count when they are everything that was said, right after Wingman did something. */
const BARE = new RegExp(`^(?:${any(
  `(?:this|that|it|this (?:app|thing|ai|assistant|bot))(?:'s| is| was) ${VERY}(?:a )?(?:useless|annoying|frustrating|ridiculous|infuriating|terrible|awful|horrible|garbage|trash|joke|unusable|stupid|dumb|unacceptable|crap|shit|bullshit|bad|not good|driving me crazy)`, "(?:what the (?:hell|fuck|heck|actual fuck)|wtf|ffs|smh|for (?:fuck'?s|god'?s|christ'?s) sake|are you (?:kidding|serious|joking)(?: me)?(?: right now)?|you've got to be kidding(?: me)?|unbelievable|ridiculous|useless|terrible|fuck|shit|damn it|damnit|goddamn it|this sucks|that sucks|fuck this|screw this)", `i(?:'m| am) ${VERY}(?:getting )?(?:frustrated|annoyed|pissed(?: off)?|mad|angry|losing my mind|sick of (?:this|it|you)|tired of (?:this|it|you)|fed up)(?: (?:with|at) (?:this|you|it))?`, "i (?:really )?(?:hate|don't like) (?:this|it|that)", "(?:terrible|awful|bad|useless|stupid|horrible) (?:answer|idea|job|reply)",
  `das (?:ist|nervt)(?: ${SEHR}(?:nervig|scheisse|mist|lacherlich|frustrierend|furchtbar|schrecklich|nutzlos|mull|unfassbar|(?:ein )?witz|zum kotzen|mich)| (?:mich|total|echt))?`, "(?:so ein |ach )?(?:mist|scheisse|scheiss|quatsch)", "was (?:soll|zum teufel|zur holle)(?: (?:das|der (?:scheiss|mist|quatsch)|der)(?: jetzt| denn)?)?", "das (?:kann|darf) (?:doch )?nicht (?:wahr|dein ernst) sein", "(?:ist das )?dein ernst", "willst du mich verarschen", `ich bin ${SEHR}(?:genervt|sauer|frustriert|wutend)`, "es reicht(?: mir)?",
  `(?:esto|eso|esta app) es ${MUY}(?:un |una )?${MUY}(?:mierda|ridicul[oa]|frustrante|inutil|basura|asco|horrible|desastre|verguenza|absurdo)`, "que (?:asco|mierda|frustrante|desastre|frustracion|rabia)", "(?:joder|mierda|cono|no me jodas|es en serio|en serio)", "(?:estoy|me tienes) (?:muy |tan )?(?:hart[oa]|enfadad[oa]|frustrad[oa])(?: de esto)?",
  `(?:c'est|cette appli est) ${TRES}(?:nul(?:le)?|de la merde|ridicule|frustrante?|enervante?|penible|inutile|une blague|insupportable)`, "(?:j'en ai (?:marre|assez|ras le bol)(?: de (?:ca|toi))?|ca m'enerve|putain|merde|bordel|tu te fous de moi|tu rigoles|serieux|c'est pas possible)",
  `(?:questo|quest'app|questa app)? ?(?:e|fa) ${MOLTO}(?:inutile|ridicol[oa]|schifo|frustrante|pessim[oa]|una (?:merda|vergogna|presa in giro))`, "(?:che (?:schifo|palle|disastro|merda)|cazzo|ma dai|sono (?:stufo|stufa|arrabbiat[oa]|frustrat[oa])|mi prendi in giro|non ci credo)",
  `(?:isso|isto|esse app) e ${MUITO}(?:um |uma )?${MUITO}(?:ridicul[oa]|merda|porcaria|droga|frustrante|inutil|horrivel|absurdo|lixo)`, "(?:que (?:droga|merda|porcaria|raiva|saco|lixo)|puta merda|caralho|ta de brincadeira|(?:estou|to) (?:fart[oa]|irritad[oa]|frustrad[oa])(?: disso| com isso)?)",
)})[!?.… ]*$`);

/** Glad: only when it is all they said. "I love that song" is about the song. */
const LOVE = new RegExp(`^(?:${any(
  "(?:i )?(?:really |absolutely |just )?(?:love|like) (?:that|this|it)(?: (?:so much|a lot))?", "loved? it", `${THAT} ${VERY}(?:perfect|great|amazing|awesome|brilliant|excellent|fantastic|wonderful|exactly (?:right|it|what i (?:wanted|needed|meant|asked for)))`, "(?:perfect|awesome|amazing|brilliant|exactly|spot on|nailed it|fantastic|excellent)", "you nailed (?:it|that)", "(?:great|good|nice|excellent|amazing) (?:job|work|one)", "well done", `you(?:'re| are) ${VERY}(?:the best|amazing|awesome|great|a lifesaver|brilliant|so good|so helpful|a genius)`, "exactly what i (?:wanted|needed)", "that (?:helped|helps)(?: (?:a lot|so much))?",
  `(?:das (?:ist|war) )?${SEHR}(?:perfekt|genial|klasse|spitze|grossartig|genau richtig|hervorragend|wunderbar)`, `das (?:ist|war) ${SEHR}(?:toll|super|gut|cool)`, "(?:ich )?liebe (?:es|das)", "(?:gut|toll|super|klasse) gemacht", "gute arbeit", `du bist ${SEHR}(?:der beste|die beste|das beste|super|toll|klasse|genial|spitze)`, "genau (?:das|so) (?:wollte|brauchte|meinte) ich",
  "me encanta(?: esto| eso)?", "(?:eso )?(?:es |esta )?(?:perfecto|genial|excelente|estupendo|fantastico|increible)", "(?:muy )?bien hecho", "buen trabajo", "eres (?:el|la) mejor", "justo lo que (?:queria|necesitaba)",
  "j'adore(?: ca)?", `(?:c'est )?${TRES}(?:parfait|genial|excellent|exactement ca|formidable|top)`, "(?:bien|bon) (?:joue|travail)", "beau travail", "tu es (?:genial|geniale|le meilleur|la meilleure|super)", "exactement ce que je voulais",
  "(?:lo adoro|mi piace(?: molto| tantissimo)?)", `(?:e )?${MOLTO}(?:perfetto|fantastico|ottimo|eccellente|stupendo)`, "(?:ottimo|bel|buon) lavoro", "ben fatto", "sei (?:il migliore|la migliore|fantastico|un grande|bravissimo)", "proprio quello che volevo",
  "(?:adorei|amei)(?: isso)?", `(?:isso )?(?:e |ficou |esta )?${MUITO}(?:perfeito|excelente|otimo|incrivel|maravilhoso)`, "(?:otimo|bom|belo) trabalho", "(?:muito )?bem feito", "(?:voce|vc) e (?:o melhor|a melhor|demais|incrivel)", "exatamente o que eu queria",
)}(?:,? (?:thanks|thank you|thx|wingman|man|bro|dude|danke|gracias|merci|grazie|obrigad[oa]|buddy|mate|so much|a lot|dir|mille|mucho|beaucoup))*[!.… ]*)+$`);

/** A wish about Wingman itself. The rest of the sentence is the wish, in their words. */
const APP = "(?:you|wingman|this app|the app|this thing|this)", WISH: RegExp[] = [
  new RegExp(`^(?:i (?:really |just )?wish|if only) (?:that )?${APP} (?:could|would|can|will|had|knew|did|were able to|was able to) (.{4,})$`), new RegExp(`^(?:i (?:really |just )?wish|if only) (?:that )?${APP} (?:didn't|wouldn't|weren't|wasn't|don't) (.{4,})$`), new RegExp(`^(?:it(?:'d| would) be|would be) ${VERY}(?:nice|great|cool|good|awesome|amazing|helpful|useful|sick) if ${APP} (?:could|would|can|had|did|were able to|also) (.{4,})$`), new RegExp(`^${APP} should (?:really |also |just )?(?:be able to|have (?:a|an) (?:feature|way|button|option) (?:to|for)|let me) (.{4,})$`), /^(?:please |can you |could you )*add (?:a |an )(?:feature|option|button|setting) (?:to|for|that|where|so) (.{4,})$/,
  /^ich wunscht?e?,? (?:mir,? )?(?:dass )?(?:du|die app|wingman) (?:konntest |konnte |wurdest |wurde |hattest )?(.{4,})$/, /^(?:es )?ware (?:echt |total |wirklich |sehr )?(?:schon|toll|gut|super|cool|praktisch|nett),? wenn (?:du|die app|wingman) (.{4,})$/, /^(?:schon|toll|cool|super) ware(?: es)?,? wenn (?:du|die app|wingman) (.{4,})$/, /^kannst du nicht (?:irgendwann |mal )?lernen,? (.{4,})$/,
  /^ojala (?:que )?(?:tu |wingman |la app )?(?:pudieras|pudiera|supieras|supiera|tuvieras) (.{4,})$/, /^(?:me gustaria|estaria (?:muy )?bien|seria (?:muy )?(?:genial|bueno|util|estupendo)) (?:que|si) (?:tu |wingman |la app )?(?:pudieras|pudiera|supieras|tuvieras) (.{4,})$/,
  /^(?:j'aimerais|je voudrais|j'aurais aime) que (?:tu|l'appli|wingman) (?:puisses?|saches?|puisse|sache) (.{4,})$/, /^(?:ce|ca) serait (?:vraiment |tres )?(?:bien|genial|super|cool|top|pratique) (?:si|que) (?:tu|l'appli|wingman) (?:pouvais|pouvait|savais|savait|puisses) (.{4,})$/, /^si seulement (?:tu|l'appli|wingman) (?:pouvais|pouvait|savais|savait) (.{4,})$/,
  /^(?:vorrei|mi piacerebbe) che (?:tu |l'app |wingman )?(?:potessi|potesse|sapessi|sapesse) (.{4,})$/, /^sarebbe (?:molto )?(?:bello|utile|fantastico|comodo) se (?:tu |l'app |wingman )?(?:potessi|potesse|sapessi|sapesse) (.{4,})$/, /^magari (?:tu )?(?:potessi|sapessi) (.{4,})$/,
  /^(?:eu )?(?:queria|gostaria) que (?:voce|vc|o app|o wingman) (?:pudesse|soubesse|conseguisse) (.{4,})$/, /^seria (?:muito )?(?:bom|otimo|legal|util) se (?:voce|vc|o app|o wingman) (?:pudesse|soubesse|conseguisse) (.{4,})$/,
];
/** "Don't ask me how it was", for good. */
const NEVER = /^(?:please )?(?:(?:don't|do not|stop|quit|never) ask(?:ing)?(?: me)?(?: again)? (?:for (?:my )?(?:feedback|opinion|ratings?|reviews?)|how (?:it|that|you|scout|they) (?:was|went|did)|(?:if|whether) (?:it|that|this) was (?:right|good|ok|okay))|no (?:more )?feedback questions|i don't want to (?:give|leave) (?:any )?(?:feedback|ratings?)|frag (?:mich )?(?:nicht|nie)(?: mehr| wieder)? nach (?:feedback|(?:meiner|einer) (?:meinung|bewertung)))(?: (?:again|anymore|any more|please|bitte))*$/;
/** "What do you learn from me?" is answered by code, because only the settings know. */
const ABOUT = /^(?:(?:hey |ok )?(?:wingman,? )?)?(?:what (?:do you|does wingman|are you) (?:learn(?:ing)?|collect(?:ing)?|train(?:ing)?)(?: on)?(?: (?:from|about|with) (?:me|us|my (?:data|chats?|words|messages)))?|(?:do|are|does) (?:you|wingman) (?:train(?:ing|ed)?|learn(?:ing)?) (?:on|from|with) (?:me|my (?:data|chats?|words|messages|stuff))|what (?:data|of mine) (?:do you|is) (?:use|share|used|shared)(?: (?:for|to) train(?:ing)?)?|(?:was|what) lernst du (?:von|uber) mir|trainierst du mit meinen daten)$/;

export function sense(said: string, before: Before): Sense | null {
  const whole = typed(flat(said)).replace(/\s+([,.!?;:])/g, "$1").replace(/^[¡¿ ]+/, ""); if (!whole || whole.length > 400 || /["“”«»„]|^\s*>|\n/.test(said.trim())) return null;
  const bare = whole.replace(/[!?.… ]+$/, "").trim(); if (NEVER.test(bare)) return { sign: "never", weight: 0, pure: true }; if (ABOUT.test(bare)) return { sign: "about", weight: 0, pure: true };
  // "That's perfect" to a question it asked is an answer to that.
  if (before.fresh && !before.asked && bare.length < 80 && LOVE.test(bare)) return { sign: "love", weight: 1, pure: true };
  for (const re of WISH) { const m = bare.match(re); if (m) { const what = own(said, m[1]!); return { sign: "wish", weight: 1, pure: true, what }; } }
  if (FOR_OTHERS.test(whole)) return null;
  // As it stands, and without one after the other of the words in front.
  const all = [whole]; for (let x = whole, y; all.length < 6 && (y = x.replace(LEAD, "").replace(/^[¡¿ ]+/, "")) !== x && y; x = y) all.push(y);
  const u = all.at(-1)!, end = (x: string, m: string) => !/[\p{L}\p{N}]/u.test(x.slice(m.length));
  for (const re of AT_IT) for (const x of all) { const m = x.match(re); if (m) return { sign: "upset", weight: 4, pure: end(x, m[0]) }; }
  if (!before.fresh) return null;
  for (const re of AGAIN_AND) for (const x of all) { const m = x.match(re); if (m) return { sign: "upset", weight: 3, pure: end(x, m[0]) }; }
  if (all.some(x => x.length < 70 && BARE.test(x))) return { sign: "upset", weight: 3, pure: true };
  // A question about right and wrong is a question.
  if (/\?\s*$/.test(said) && !/^(?:why|warum)/.test(u)) return null;
  for (const [why, re, long] of WRONG) { if (long && !before.long) continue; for (const x of all) { const m = x.match(re); if (m) return { sign: "wrong", why, weight: why === "long" || why === "slow" ? 1 : 2, pure: end(x, m[0]) }; } }
  return null;
}
/** The same words as they were written, with their capitals and accents. */
const own = (said: string, part: string) => { const w = said.trim().replace(/[!?.… ]+$/, "").split(/\s+/), n = part.split(" ").length; return w.slice(-n).join(" "); };

// ---------- the same thing asked again ----------
/** Words that ask, please and point, in the six languages. What is left is what it is about. */
const EMPTY = new Set(`a an the this that these those my your our me i you it is are was be do does did can could would will shall should have has had to of in on at by for from with about into and or but if so just now again please thanks hey ok okay wingman want wants need like give get find show tell look search let lets see what whats which who where when how why much many some any all said say asked ask meant mean instead no not yes wait actually there here next another other more last
  der die das den dem des ein eine einen einem einer mein meine mir mich dir du ich es ist sind war und oder aber wenn bitte danke mal doch noch jetzt nochmal wieder zeig such suche finde gib sag kannst konntest will mochte hatte gern was wer wie wo wann warum welche welcher mit von zu zum zur fur auf im am an nach nicht nein ja sagte gesagt
  el la los las un una unos unas mi mis me te tu yo es son esta estan y o pero si por favor gracias otra vez ahora quiero necesito busca dame muestra muestrame dime puedes podrias que quien como donde cuando cual para con de del en al no dije
  le les des du mon ma mes moi je tu il c est sont et ou mais s'il te plait merci encore maintenant veux voudrais besoin cherche trouve donne montre dis peux pourrais quoi qui comment quand quel quelle pour avec de dans sur au aux non dit
  il lo gli uno mio mia miei mi ti io sono e ma se per favore grazie ancora adesso voglio vorrei cerca trova dammi mostra dimmi puoi potresti che chi come dove quando quale con di da del della in su non detto
  o os um uma meu minha eu voce vc sou sao se por favor obrigado novamente agora quero preciso procura encontra mostra diga pode poderia quem como onde quando qual para com do da no na nao disse`.split(/\s+/));
const about = (s: string) => [...new Set((flat(s).match(/[\p{L}\p{N}]+/gu) ?? []).filter(w => (w.length > 1 || /\d/.test(w)) && !EMPTY.has(w)).map(w => /^\d/.test(w) ? w : w.replace(/(?<=\w{3})(?:s|es|n|en)$/, "").slice(0, 6)))];
/** 2: the same thing in the same or other words. 1: nearly the same, one word was added. 0: something else. A changed number, name or place is a
 *  new question, not the old one again. */
export function sameAgain(now: string, before: string): 0 | 1 | 2 {
  const a = about(now), b = about(before); if (a.length < 2 || b.length < 2) return 0; const both = a.filter(w => b.includes(w)).length, onlyA = a.filter(w => !b.includes(w)), onlyB = b.filter(w => !a.includes(w));
  if (!onlyA.length && !onlyB.length) return 2;
  // "I said flights to Rome": they say themselves that it is the second time.
  if (/^(?:no[,. ]+)?(?:i (?:said|asked|meant|told you)|ich (?:sagte|hab|habe|meinte)|(?:he dicho|dije|te pedi)|(?:j'ai dit|je t'ai demande)|(?:ho detto|ti ho chiesto)|(?:eu disse|eu pedi))\b/.test(flat(now)) && both >= 2 && both / Math.min(a.length, b.length) >= .6) return 2;
  if (onlyA.length && onlyB.length || [...onlyA, ...onlyB].some(w => /\d/.test(w))) return 0;
  return both >= 3 && onlyA.length + onlyB.length === 1 ? 1 : 0;
}
