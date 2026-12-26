import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const lemma: Record<
  "verb" | "noun" | "adjective",
  (s: string) => string
> = require("wink-lemmatizer");
const tags: Record<string, string[]> = require("wink-lexicon").lexicon;
import type { Sense } from "../shared/rules.ts";
const entries: Record<string, Sense[]> = {};
for (const row of `A|article|One unspecified thing.|एक|A bird flew by.|ə
I|pronoun|The person speaking.|मैं|I can swim.|aɪ
AT|preposition|In a particular place.|पर|Meet me at school.
AN|article|One, before a vowel sound.|एक|She ate an apple.
US|pronoun|The speaker and others as an object.|हमें|Join us.
HE|pronoun|A male person already mentioned.|वह|He can sing.
THE|article|Identifies a particular thing.|वह विशेष वस्तु|Close the door.
BE|verb|To exist.|होना|Let it be.
NO|adverb|A negative answer.|नहीं|No, thank you.
THEN|adverb|At that time.|तब|I was young then.
NOW|adverb|At the present time.|अभी|Start now.
CAN|verb|To be able to.|सकना|I can dance.
CAN|noun|A metal container.|धातु का डिब्बा|Open the can.
HAT|noun|A covering for the head.|टोपी|Wear a hat.
SCAN|verb|To look over quickly.|सरसरी नज़र डालना|Scan the page.
BUS|noun|A large road vehicle for passengers.|बस|We took the bus.
HATE|verb|To dislike someone or something intensely.|किसी व्यक्ति या चीज़ से बहुत नफ़रत करना।|I hate being late.|heɪt
HEN|noun|An adult female chicken.|मुर्गी|The hen laid an egg.|hɛn
KNOW|verb|To have information about.|जानना|I know the way.
CAR|noun|A motor vehicle.|कार|The car stopped.
CART|noun|A wheeled vehicle for carrying goods.|गाड़ी|Push the cart.
ART|noun|Creative expression.|कला|She loves art.
CAT|noun|A small domesticated feline.|बिल्ली|The cat slept.
RUN|verb|To move quickly on foot.|दौड़ना|Run home.
SAW|noun|A tool with a toothed blade for cutting.|आरी|Use a saw.|sɔː
EAT|verb|To consume food.|खाना
SEE|verb|To perceive with the eyes.|देखना
HAPPINESS|noun|A feeling of joy.|खुशी
IN|preposition|Inside.|के अंदर
IT|pronoun|A thing already mentioned.|यह
ISLAND|noun|Land surrounded by water.|द्वीप
ON|preposition|Resting upon.|के ऊपर
TO|preposition|In the direction of.|की ओर
AS|conjunction|While.|जब
AND|conjunction|Also, in addition.|और
ANT|noun|A small social insect.|चींटी
RAT|noun|A long-tailed rodent.|चूहा
MAT|noun|A small floor covering.|चटाई
BAT|noun|A flying mammal.|चमगादड़
SATIN|noun|A smooth shiny fabric.|साटन
DOG|noun|A domesticated canine.|कुत्ता
GO|verb|To move away.|जाना
SUN|noun|The star warming Earth.|सूरज
FUN|noun|Enjoyment.|मज़ा
WORD|noun|A unit of language.|शब्द
GAME|noun|An activity played for enjoyment.|खेल`.split("\n")) {
  const [word, pos, en, local, example, sound] = row.split("|");
  (entries[word] ??= []).push({ pos, en, local, example, sound });
}
const excluded = new Set(
  "CATS RAN ATE DOGS RUNNING BETTER BEST WORSE WORST HAPPIER HAPPIEST WENT GONE MEN WOMEN CHILDREN TEETH FEET MICE WAS WERE IS ARE BEEN HAS HAD DID DONE".split(
    " ",
  ),
);
// Common bare abbreviations and unit symbols sometimes have lowercase synset entries.
const shortForms = new Set(
  "KM CM MM MG KG ML MS FT MPH KPH HZ GHZ KB MB GB TB USD EUR INR DR MR MRS PROF LTD INC ETC EST DEPT USA UK NASA BBC FBI CIA CPU HTML URL DNA TV WWW".split(
    " ",
  ),
);
const functionWords = new Set(
  "A I AT AN US HE THE BE NO THEN NOW CAN IN IT ON TO AS AND".split(" "),
);

// Match the lexical category against a real lemma. Never reject on endings alone.
// A distinct noun (e.g. ROSE) may survive removal of a past-tense reading.
function eligibility(key: string) {
  const noun = lemma.noun(key),
    verb = lemma.verb(key),
    adj = lemma.adjective(key);
  const parts = Object.hasOwn(tags, key) ? tags[key] : [];
  const plural = noun !== key;
  const conjugated = verb !== key;
  const compared = adj !== key;
  const inflectedOnly =
    parts.length > 0 &&
    parts.every((t) =>
      [
        "NNS",
        "VBD",
        "VBN",
        "VBG",
        "VBZ",
        "JJR",
        "JJS",
        "RBR",
        "RBS",
        "NNP",
        "NNPS",
      ].includes(t),
    );
  return {
    changed: plural || conjugated || compared || inflectedOnly,
    allows(pos: string) {
      if (inflectedOnly) return false;
      if (pos === "noun")
        return !plural && !(conjugated && key.endsWith("ing"));
      if (pos === "verb") return !conjugated;
      return !compared && !conjugated;
    },
  };
}
// Explain a rejection only after eligibility has been decided.
export function rejection(word: string, unknown = false) {
  const key = word.toLowerCase();
  const parts = Object.hasOwn(tags, key) ? tags[key] : [];
  if (shortForms.has(word))
    return word + " is an abbreviation. Try a full word.";
  // A guessed base form may be used, absent or require dropping the new tile.
  // Explain the rule without disclosing possible plays.
  if (lemma.noun(key) !== key && (parts.includes("NNS") || excluded.has(word)))
    return word + " is plural. Use a singular noun.";
  if (lemma.verb(key) !== key && parts.some((t) => t.startsWith("VB")))
    return word + " is a verb form. Use the base verb.";
  if (
    lemma.adjective(key) !== key &&
    parts.some((t) => ["JJR", "JJS", "RBR", "RBS"].includes(t))
  )
    return word + " is a comparison. Use the base adjective.";
  if (parts.includes("NNP"))
    return word + " is a proper name. Try a common word.";
  return unknown
    ? "Unknown word · " + word + " isn’t in this dictionary."
    : word + " isn’t a base word. Try the singular or the base verb.";
}
type Result = {
  status: "eligible" | "ineligible" | "unknown" | "unavailable";
  senses: Sense[];
};
const data = new Map<string, Buffer>();
// Read exact lemma offsets, without WordNet's morphological search.
function wordnet(word: string) {
  let found = false;
  const form = eligibility(word.toLowerCase());
  const senses: Sense[] = [];
  for (const [part, pos] of Object.entries({
    noun: "noun",
    verb: "verb",
    adj: "adjective",
    adv: "adverb",
  })) {
    function file(name: string) {
      const path = "node_modules/wordnet-db/dict/" + name + "." + part;
      if (!data.has(path)) data.set(path, readFileSync(path));
      return data.get(path)!;
    }
    const key = word.toLowerCase();
    const idx = file("index"),
      start = idx.indexOf("\n" + key + " ");
    if (start < 0) continue;
    found = true;
    if (!form.allows(pos)) continue;
    const fields = idx
      .toString("utf8", start + 1, idx.indexOf(10, start + 1))
      .trim()
      .split(" ");
    const db = file("data");
    for (const offset of fields.slice(-Number(fields[2])).map(Number)) {
      const [head, gloss] = db
        .toString("utf8", offset, db.indexOf(10, offset))
        .split("|");
      const tokens = head.split(" ");
      if (
        !tokens
          .slice(4, 4 + 2 * parseInt(tokens[3], 16))
          .some((w, i) => i % 2 === 0 && w === key) ||
        /abbreviation|acronym|plural of|^\(plural\)|past tense|comparative of|superlative of|short for /i.test(
          gloss,
        )
      )
        continue;
      senses.push({
        pos,
        en: gloss.split('"')[0].trim().replace(/;$/, ""),
        example: gloss.split('"')[1],
      });
    }
  }
  return { senses, known: found || form.changed };
}
export async function lookup(word: string, live = false): Promise<Result> {
  try {
    if (!/^[a-zA-Z]{1,10}$/.test(word))
      return { status: "ineligible", senses: [] };
    word = word.toUpperCase();
    if (excluded.has(word) || shortForms.has(word))
      return { status: "ineligible", senses: [] };
    const { senses, known } =
      live && word !== "SAW" && !functionWords.has(word)
        ? wordnet(word)
        : { senses: entries[word] || [], known: false };
    return {
      status: senses.length ? "eligible" : known ? "ineligible" : "unknown",
      senses: senses.map(({ local, ...s }) => s),
    };
  } catch {
    return { status: "unavailable", senses: [] };
  }
}
const cache = new Map<string, { until: number; value: string }>();
// Match the gloss, not its position. WordNet has multiple unrelated senses.
const localGlosses = new Map([
  [
    "feline mammal usually having thick soft fur and no ability to roar: domestic cats; wildcats",
    "बिल्ली परिवार का प्राणी, जैसे घरेलू या जंगली बिल्ली।",
  ],
  ["an informal term for a youth or man", "युवक या आदमी के लिए अनौपचारिक शब्द।"],
  [
    "a spiteful woman gossip",
    "दूसरों की बुराई करने वाली महिला के लिए अपमानजनक शब्द।",
  ],
  [
    "the leaves of the shrub Catha edulis which are chewed like tobacco or used to make tea; has the effect of a euphoric stimulant",
    "ख़ात की उत्तेजक पत्तियाँ, जिन्हें चबाया जाता है या जिनकी चाय बनाई जाती है।",
  ],
  ["a whip with nine knotted cords", "नौ गाँठदार रस्सियों वाला कोड़ा।"],
  [
    "a large tracked vehicle that is propelled by two endless metal belts; frequently used for moving earth in construction and farm work",
    "धातु की दो पट्टियों पर चलने वाली मिट्टी हटाने की भारी मशीन।",
  ],
  [
    "any of several large cats typically able to roar and living in the wild",
    "बिल्ली परिवार का बड़ा जंगली जीव जो दहाड़ सकता है।",
  ],
  ["beat with a cat-o'-nine-tails", "नौ रस्सियों वाले कोड़े से मारना।"],
  ["eject the contents of the stomach through the mouth", "उल्टी करना।"],
  [
    "charge against a citizen's person or property or activity for the support of government",
    "सरकार द्वारा व्यक्ति, संपत्ति या गतिविधि पर लगाया गया कर।",
  ],
  ["levy a tax on", "कर लगाना।"],
  [
    "set or determine the amount of (a payment such as a fine)",
    "जुर्माने जैसे भुगतान की राशि तय करना।",
  ],
  ["use to the limit", "पूरी क्षमता तक इस्तेमाल करना।"],
  ["make a charge against or accuse", "आरोप लगाना।"],
  [
    "an edge tool with a heavy bladed head mounted across a handle",
    "कुल्हाड़ी, हत्थे पर भारी और धारदार फलक वाला औज़ार।",
  ],
  ["chop or split with an ax", "कुल्हाड़ी से काटना या चीरना।"],
  ["terminate", "समाप्त करना।"],
  [
    "singing jazz; the singer substitutes nonsense syllables for the words of the song and tries to sound like a musical instrument",
    "जैज़ गायन की शैली जिसमें गायक शब्दों की जगह ध्वनियों से वाद्य यंत्र की नकल करता है।",
  ],
  [
    "flee; take to one's heels; cut and run",
    "जल्दी से भाग जाना या वहाँ से निकल जाना।",
  ],
]);
function translatedGlosses(word: string, senses: Sense[]) {
  return (
    ["CAT", "TAX", "AX", "SCAT"].includes(word) &&
    senses.length > 0 &&
    senses.every((s) => localGlosses.has(s.en))
  );
}
export function hasHindi(word: string, senses: Sense[]) {
  if (translatedGlosses(word, senses)) return true;
  return (
    entries[word]?.length === senses.length &&
    senses.every(
      (s, i) => s.en === entries[word][i].en && s.pos === entries[word][i].pos,
    )
  );
}
export function recapSenses(word: string, senses: Sense[]) {
  if (translatedGlosses(word, senses))
    return senses.map((s) => ({ ...s, local: localGlosses.get(s.en)! }));
  return hasHindi(word, senses) ? entries[word] : senses;
}
export async function translate(
  word: string,
  senses: Sense[],
  lang: string,
  live: boolean,
  request: typeof fetch = fetch,
  reserve?: () => void,
) {
  if (lang === "en") return senses;
  if (lang === "hi" && hasHindi(word, senses)) return recapSenses(word, senses);
  if (!live) throw Error("Demo language unavailable");
  const url = process.env.TRANSLATE_URL?.trim();
  const geminiKey = !url ? process.env.GEMINI_API_KEY?.trim() : undefined;
  if (!url && !geminiKey) throw Error();
  const model = encodeURIComponent(
    process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
  );
  const keys = senses.map((s) =>
    JSON.stringify([url || "gemini:" + model, word, s.pos, s.en, lang]),
  );
  const result = senses.map((s, i) => {
    const hit = cache.get(keys[i]);
    return {
      ...s,
      local: hit && hit.until > Date.now() ? hit.value : undefined,
    };
  });
  const missing = result.flatMap((s, i) => (s.local ? [] : [i]));
  if (!missing.length) return result;
  function save(i: number, value: string) {
    result[i].local = value;
    if (cache.size >= 4096) cache.delete(cache.keys().next().value!);
    cache.set(keys[i], { until: Date.now() + 3600000, value });
  }
  if (url) {
    await Promise.all(
      missing.map(async (i) => {
        const s = senses[i];
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const res = await request(url, {
              method: "POST",
              signal: AbortSignal.timeout(4000),
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                source: "en",
                target: lang,
                q: s.en,
                format: "text",
                api_key: process.env.TRANSLATE_KEY,
              }),
            });
            const local = ((await res.json()) as any).translatedText;
            if (res.ok && typeof local === "string" && local.trim()) {
              save(i, local);
              return;
            }
          } catch {}
        }
        throw Error("LibreTranslate did not return a translation");
      }),
    );
    return result;
  }
  // One explicit Gemini request for all uncached meanings, with no automatic retries.
  reserve?.();
  const batch = missing.length > 1;
  const definitions = missing.map((i) => senses[i].en);
  const res = await request(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      signal: AbortSignal.timeout(6000),
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": geminiKey!,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [
            {
              text: batch
                ? "Translate each English definition into concise Hindi in Devanagari. Return a JSON array of strings in the same order."
                : "Translate this English definition into concise Hindi in Devanagari. Return the translation alone.",
            },
          ],
        },
        contents: [
          {
            role: "user",
            parts: [
              { text: batch ? JSON.stringify(definitions) : definitions[0] },
            ],
          },
        ],
        generationConfig: {
          maxOutputTokens: Math.min(4096, 256 * missing.length),
          ...(batch
            ? {
                responseMimeType: "application/json",
                responseSchema: { type: "ARRAY", items: { type: "STRING" } },
              }
            : {}),
        },
      }),
    },
  );
  const data = (await res.json()) as {
    candidates?: {
      finishReason?: string;
      content?: { parts?: { text?: string; thought?: boolean }[] };
    }[];
  };
  const candidate = data.candidates?.[0];
  const local = candidate?.content?.parts
    ?.filter((p) => !p.thought && typeof p.text === "string")
    .map((p) => p.text)
    .join("")
    .trim();
  if (!res.ok || candidate?.finishReason !== "STOP" || !local)
    throw Error("Hindi translation incomplete");
  const values = batch ? JSON.parse(local) : [local];
  if (
    !Array.isArray(values) ||
    values.length !== missing.length ||
    values.some((x) => typeof x !== "string" || !x.trim())
  )
    throw Error("Hindi translation count mismatch");
  missing.forEach((i, j) => save(i, values[j].trim()));
  return result;
}
