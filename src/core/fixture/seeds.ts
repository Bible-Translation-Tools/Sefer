import { Schema } from "effect";

/**
 * Deliberate mistakes laid over a pristine fixture project, so the committed
 * books stay the real text and every mistake is one readable entry in
 * `fixtures/en-ulb-seeded/seeds.json`. Only `effect` is imported:
 * `tools/fixtures/enUlbZip.ts` runs this under plain Node as well as Vite.
 */
const Seed = Schema.Struct({
  id: Schema.String,
  /** The book code, as in the file name: `ROM` for `46-ROM.usfm`. */
  book: Schema.String,
  /** `chapter:verse` where the find text starts; verse `0` is the chapter's head, before its first `\v`. */
  at: Schema.String,
  find: Schema.String,
  replace: Schema.String,
  /** What the mistake is meant to show; for people, not for the code. */
  meant: Schema.String,
});

type Seed = typeof Seed.Type;

/** `seeds.json`'s text, decoded; throws on a malformed entry. */
export const parseSeeds = (json: string): readonly Seed[] =>
  Schema.decodeUnknownSync(Schema.Array(Seed))(JSON.parse(json));

const CHAPTER = /\\c (\d+)(?!\d)/gu;
const VERSE = /\\v (\d+)(?!\d)/gu;

const nextMatch = (pattern: RegExp, text: string, from: number, wanted?: number) => {
  pattern.lastIndex = from;
  for (let match = pattern.exec(text); match !== null; match = pattern.exec(text))
    if (wanted === undefined || Number(match[1]) === wanted) return match;
  return undefined;
};

/** The span of `chapter:verse` in a USFM book, or undefined when the book has no such place. */
const regionOf = (text: string, at: string): { from: number; to: number } | undefined => {
  const [chapter, verse] = at.split(":").map(Number);
  if (chapter === undefined || verse === undefined) return undefined;
  const head = nextMatch(CHAPTER, text, 0, chapter);
  if (head === undefined) return undefined;
  const start = head.index + head[0].length;
  const chapterEnd = nextMatch(CHAPTER, text, start)?.index ?? text.length;
  if (verse === 0) return { from: start, to: nextMatch(VERSE, text, start)?.index ?? chapterEnd };
  const found = nextMatch(VERSE, text, start, verse);
  if (found === undefined || found.index >= chapterEnd) return undefined;
  const after = found.index + found[0].length;
  return {
    from: found.index,
    to: Math.min(nextMatch(VERSE, text, after)?.index ?? chapterEnd, chapterEnd),
  };
};

/**
 * One seed applied to one book's text: the first `find` that STARTS inside the
 * named verse is replaced (it may run on past it, as a swap of two verses does).
 * Throws, naming the seed, when the text is not there — a seed that silently
 * did nothing would make the fixture lie about what it holds.
 */
const applySeed = (text: string, seed: Seed): string => {
  const region = regionOf(text, seed.at);
  const index = region === undefined ? -1 : text.indexOf(seed.find, region.from);
  if (region === undefined || index < 0 || index >= region.to)
    throw new Error(`seed ${seed.id}: "${seed.find}" is not at ${seed.book} ${seed.at}`);
  return text.slice(0, index) + seed.replace + text.slice(index + seed.find.length);
};

const bookOf = (fileName: string): string | undefined =>
  /^\d+-([0-9A-Z]{3})\.usfm$/u.exec(fileName)?.[1];

/** Every seed applied, in order, to the files (by file name) of one project. */
export const applySeeds = (
  files: Readonly<Record<string, string>>,
  seeds: readonly Seed[],
): Record<string, string> => {
  const out: Record<string, string> = { ...files };
  for (const seed of seeds) {
    const name = Object.keys(out).find((candidate) => bookOf(candidate) === seed.book);
    const text = name === undefined ? undefined : out[name];
    if (name === undefined || text === undefined)
      throw new Error(`seed ${seed.id}: no book ${seed.book}`);
    out[name] = applySeed(text, seed);
  }
  return out;
};
