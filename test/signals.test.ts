// Signs that somebody is unhappy, read from what people really say. The second half matters most: what must not be taken for one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { sameAgain, sense } from "../src/core/signals.ts";

const after = { fresh: true, long: true }, is = (l: Record<string, string[]>, before = after) => { for (const [want, all] of Object.entries(l)) for (const s of all) { const g = sense(s, before); assert.equal(g ? g.why ?? g.sign : "nothing", want, s); } };

test("what is wrong with an answer, in six languages", () => {
  is({
    wrong: ["That's wrong", "no, that’s wrong", "That's just not true.", "nope that isn't right", "You're wrong again", "wrong answer", "bro you made that up", "That was wrong, it's on Tuesday", "thats wrong", "ok thats not right at all",
      "Das ist falsch", "Nein, das stimmt doch nicht", "Das stimmt so nicht!", "das war leider falsch, es ist Dienstag", "falsch", "Eso está mal", "No, eso no es cierto", "te has equivocado otra vez", "C'est faux", "non, c’est pas vrai", "Tu t'es trompé", "È sbagliato", "no, non è vero", "Hai sbagliato", "Isso está errado", "não, isso não está certo", "você errou"],
    other: ["That's not what I asked for", "not what I meant", "I didn't ask for that", "no, that's not what I said", "you misunderstood me", "thats not what i asked", "you didn't do what I asked", "not helpful", "Das hab ich nicht gemeint", "so wollte ich das nicht", "das habe ich nicht gesagt", "Eso no es lo que te pedí", "no te pedí eso", "C'est pas ce que j'ai demandé", "ce n'est pas ça", "Non è quello che ho chiesto", "Não foi isso que eu pedi"],
    undone: ["You didn't do it", "it didn't work", "that still doesn't work", "nothing happened", "you never sent it", "it's still not there", "that doesnt work", "You forgot the milk", "why didn't you send it?", "Das hat nicht geklappt", "das funktioniert immer noch nicht", "Du hast es gar nicht gemacht", "es ist nichts passiert", "No funcionó", "no lo has hecho", "Ça marche pas", "ça n'a pas marché", "Non ha funzionato", "Não funcionou"],
    long: ["That's way too long", "too long", "you talk too much", "Das ist viel zu lang", "du redest zu viel", "demasiado largo", "c'est trop long", "troppo lungo", "muito longo"],
    slow: ["You're so slow", "that took forever", "why are you so slow?", "Du bist echt langsam", "das dauert ewig", "eres muy lento", "t'es trop lent", "sei lento", "você é muito lento"],
  });
  assert.equal(sense("That was wrong, it's on Tuesday", after)!.pure, false, "there is more in it: what is right"); assert.equal(sense("no, that's wrong!", after)!.pure, true);
});

test("strong words, said to it or right after it did something", () => {
  is({ upset: ["You're useless", "you are so fucking stupid", "I hate you", "shut up", "you never listen", "you keep getting this wrong", "youre useless", "this app sucks", "Du bist so nutzlos", "du nervst", "du verstehst gar nichts", "Eres un inútil", "no sirves para nada", "T'es vraiment nul", "tu m'énerves", "Sei proprio inutile", "non capisci niente", "Você é inútil", "cala a boca"] }, { fresh: false } as any);
  is({ upset: ["What the hell", "wtf?!", "this is ridiculous", "ugh, this is so annoying", "are you kidding me??", "I'm so frustrated with this", "how many times do I have to say this", "I already told you that", "I told you this three times", "fine, I'll do it myself", "why can't you just do what I say", "Das nervt", "so ein Mist", "Wie oft muss ich das noch sagen?", "das hab ich dir doch schon dreimal gesagt", "dann mach ich es halt selbst", "Willst du mich verarschen?", "¡Qué desastre!", "ya te lo dije", "lo hago yo mismo", "¿Cuántas veces te lo tengo que decir?", "C'est nul", "j'en ai marre", "je te l'ai déjà dit", "je vais le faire moi-même", "Che schifo", "te l'ho già detto", "lo faccio da solo", "Que droga", "já te disse isso", "eu mesmo faço"] });
});

test("glad, wishes, and leaving them alone", () => {
  is({ love: ["I love that", "love it!", "that's perfect", "That was perfect, thank you", "Great job!", "well done wingman", "you're the best", "exactly what I needed", "spot on", "Perfekt, danke", "das ist super", "gut gemacht", "Du bist der Beste", "¡Me encanta!", "perfecto, gracias", "buen trabajo", "J'adore", "c'est parfait merci", "bien joué", "Perfetto", "ottimo lavoro", "Adorei", "perfeito, obrigado"] });
  const wish = (s: string) => { const g = sense(s, { fresh: false }); assert.equal(g?.sign, "wish", s); return g!.what; };
  assert.equal(wish("I wish you could read my PDF bills aloud"), "read my PDF bills aloud"); assert.equal(wish("it would be so cool if you could water the plants"), "water the plants"); assert.equal(wish("You should be able to print things."), "print things"); assert.equal(wish("Ich wünschte, du könntest Rechnungen überweisen"), "Rechnungen überweisen"); assert.equal(wish("Es wäre schön, wenn du leiser sprechen würdest"), "leiser sprechen würdest");
  assert.equal(wish("Ojalá pudieras leerme los correos"), "leerme los correos"); assert.equal(wish("J'aimerais que tu puisses imprimer des photos"), "imprimer des photos"); assert.equal(wish("Vorrei che tu potessi chiamare il ristorante"), "chiamare il ristorante"); assert.equal(wish("Seria legal se você pudesse ler em voz alta"), "ler em voz alta");
  for (const s of ["don't ask me for feedback", "stop asking for my opinion again", "Never ask me how it was", "Frag mich nicht mehr nach Feedback"]) assert.equal(sense(s, after)?.sign, "never", s);
  for (const s of ["What do you learn from me?", "do you train on my data", "Was lernst du von mir?"]) assert.equal(sense(s, after)?.sign, "about", s);
});

test("what is no sign: other people, other things, requests, questions and answers", () => {
  const nothing = (l: string[], b: any = after) => { for (const s of l) assert.equal(sense(s, b), null, s); };
  nothing(["That's wrong what they did to her", "it's wrong to lie, isn't it?", "My boss is useless", "I hate Mondays", "I love that song", "this traffic is ridiculous", "The weather is terrible today", "is that wrong?", "Is this right?", "what's wrong with my car", "its raining, thats bad for the roof", "why don't you like jazz", "you forgot nothing, right?", "I don't like that restaurant", "write to Lena that this is unacceptable", "tell him he's an idiot", "text mum: you're the best", "say that's not what I asked", "Reply: that's perfect", "translate “you are useless” into French",
    "She said \"that's wrong\" and left", "what the hell is a blockchain", "how many times has Brazil won the world cup", "make it shorter", "shorter please", "stop", "cancel that", "no", "No, the blue one", "not now", "never mind", "you didn't tell me the price yet", "great, now add milk", "I'm tired", "I'm so mad at my landlord", "play Useless by Depeche Mode", "why is the sky blue", "you could order pizza", "I wish it was Friday", "I wish I could fly", "I wish you a nice day",
    "Schreib ihr, dass das falsch ist", "mein Chef ist unmöglich", "das Wetter ist schrecklich", "Was ist falsch an meinem Auto?", "Ich wünsche dir einen schönen Tag", "Stell den Wecker auf 7", "Mi jefe es un inútil", "escribe que eso está mal", "Odio los lunes", "me encanta esa canción de Rosalía", "Mon chef est nul", "écris-lui que c'est faux", "J'adore cette chanson", "Il mio capo è inutile", "scrivi che è sbagliato", "Meu chefe é inútil", "escreva que isso está errado",
    "Look at this email and tell me if that's wrong", "The answer is 42", "ok", "thanks", "yes please", "Was that the last one?", "it takes too long to drive there, find a train"]);
  nothing(["That's wrong", "wtf", "I love that", "this is so annoying", "das nervt"], { fresh: false }); nothing(["that's too long", "too long"], { fresh: true, long: false });
  nothing(["exactly", "perfect", "that's great"], { fresh: true, asked: true }); nothing(["that's wrong\nand here is the text of the letter", "x".repeat(500)]);
});

test("the same thing asked again, and what only looks like it", () => {
  const n = (a: string, b: string) => sameAgain(a, b);
  for (const [a, b] of [["I want flights to Rome in May", "find me flights to Rome for May"], ["Which laptop is cheapest for college?", "what's the cheapest laptop for college"], ["show me the invoice from the plumber please", "find the plumber's invoice"], ["Zeig mir bitte günstige Hotels in Hamburg", "such günstige Hotels in Hamburg"], ["busca vuelos baratos a Lima", "quiero vuelos baratos a Lima"], ["trouve un plombier à Lyon", "je cherche un plombier à Lyon"], ["I said flights to Rome", "book a hotel near the flights to Rome gate"]] as const) assert.equal(n(a, b), 2, `${a} | ${b}`);
  assert.equal(n("find cheap direct flights to Rome", "find cheap flights to Rome"), 1);
  for (const [a, b] of [["weather in Paris tomorrow", "weather in Boston tomorrow"], ["find cheap flights to Paris in May", "find cheap flights to Rome in May"], ["remind me to call mum at 6", "remind me to call mum at 5"], ["what time is it", "what time is it"], ["next song", "next song"], ["play some jazz", "find me flights to Rome"], ["find flights to Rome in May under 300 with a bag", "find flights to Rome"], ["yes", "yes"], ["how tall is Everest", "how tall is K2"]] as const) assert.equal(n(a, b), 0, `${a} | ${b}`);
});

test("long and odd text costs no time", () => {
  const t0 = performance.now(); for (const s of ["you're ".repeat(60), "so ".repeat(130), "no no no ".repeat(40), `that's ${"really ".repeat(50)}`, "das ist echt ".repeat(30), "🙂".repeat(100), "\u0000\u200b"]) { sense(s, after); sameAgain(s, s); } assert.ok(performance.now() - t0 < 500);
});
