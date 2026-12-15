import {
  Hits,
  FORMAT_VERSION as FIND_FORMAT_VERSION,
} from "@wycliffeassociates/scripture-kitchen/find-reader";
import { MaskMap } from "@wycliffeassociates/scripture-kitchen/mask-reader";
import {
  attrList,
  deserialize,
  declaredVersion,
  FORMAT_VERSION as ONION_FORMAT_VERSION,
} from "@wycliffeassociates/scripture-kitchen/reader";
import {
  FindingsSnapshot,
  FORMAT_VERSION as SOUS_FORMAT_VERSION,
} from "@wycliffeassociates/scripture-kitchen/sous-reader";
import {
  fromSettings,
  toSettings,
  type SousSettingsValues,
} from "@wycliffeassociates/scripture-kitchen/sous-settings";
import {
  Census as ProjectToc,
  FORMAT_VERSION as TOC_FORMAT_VERSION,
} from "@wycliffeassociates/scripture-kitchen/toc-reader";
import type { BookCensus as BookToc } from "@wycliffeassociates/scripture-kitchen/toc-reader";
import { Galley as GalleyHandle, initSync } from "@wycliffeassociates/scripture-kitchen/web";
import * as wasmModule from "@wycliffeassociates/scripture-kitchen/web";
import type { Analysis, DiagnosticView } from "@wycliffeassociates/sefer-text/engine/analysis";
import { placesOf } from "@wycliffeassociates/sefer-text/engine/places";
import { Context, Data, Effect, Layer, Option, Result } from "effect";

import { Observability, type ObservabilityService } from "../observability";
import {
  engineDiff,
  engineMerge,
  engineMergeSplices,
  type DecisionMap,
  type MergeSplice,
  type DiffSkeleton,
  type EngineDoorMissing,
  type MergeSide,
  type DiffOptions,
} from "./diff";
import { engineFormatEdits, readEdits, type FormatEdits, type FormatOptions } from "./format";
import {
  decodeEquivalent,
  decodeOverlay,
  decodeBlockSkeleton,
  overlayOptions,
  type BlockAddress,
  type Equivalent,
  type OverlayEdits,
  type OverlayOptions,
  type Skeleton,
} from "./overlay";

export { FindingsSnapshot };
export type { Finding, Pattern } from "@wycliffeassociates/scripture-kitchen/sous-reader";
export {
  booksByPattern,
  describe as describeFinding,
  describeProject,
  markBefore,
  type MarkBefore,
  type Message as FindingMessage,
  type MessageContext as FindingMessageContext,
  type MessageId as FindingMessageId,
  type Query as FindingQuery,
  type QueryPurpose as FindingQueryPurpose,
  type QueryPart as FindingQueryPart,
  type QueryClass as FindingQueryClass,
} from "@wycliffeassociates/scripture-kitchen/sous-messages";
export { default as FINDING_MESSAGES_EN } from "@wycliffeassociates/scripture-kitchen/sous-messages.en.json";
export {
  ordinalOf,
  patternIdentity,
  siteIdentityOf,
} from "@wycliffeassociates/scripture-kitchen/sous-identity";
export {
  SETTING_KEYS as SOUS_SETTING_KEYS,
  SOUS_SETTINGS,
  type SettingGroup as SousSettingGroup,
  type SettingKey as SousSettingKey,
  type SousSettingsValues,
} from "@wycliffeassociates/scripture-kitchen/sous-settings";
export {
  classify as classifyFinding,
  classifyDiagnostic,
  type Group as FindingGroup,
  type Scope as FindingScope,
} from "@wycliffeassociates/scripture-kitchen/sous-groups";
export type { BookCensus as BookToc } from "@wycliffeassociates/scripture-kitchen/toc-reader";
export type { MaskMap };

export class EngineLoadError extends Data.TaggedError("EngineLoadError")<{
  readonly reason: string;
  readonly cause?: unknown;
}> {}

export class VersionMismatch extends Data.TaggedError("VersionMismatch")<{
  readonly wire: "onion" | "sous" | "find" | "toc" | "mask";
  readonly found: number;
  readonly expected: number;
}> {}

export class EngineInputError extends Data.TaggedError("EngineInputError")<{
  readonly reason: string;
}> {}

export interface EngineVersion {
  readonly engine: string;
  readonly tag: string;
  readonly onionFormat: number;
  readonly sousFormat: number;
  readonly findFormat: number;
  readonly tocFormat: number;
}

export interface FindQuery {
  readonly text: string;
  readonly caseSensitive?: boolean;
  readonly wholeWord?: boolean;
  readonly limit?: number;
}

export type FindScope = "targets" | "references" | "all";

/** Half-open, in UTF-16 units. */
export interface EngineRange {
  readonly from: number;
  readonly to: number;
}

export interface EngineHit {
  readonly bookId?: string;
  readonly projected: EngineRange;
  readonly source: readonly EngineRange[];
  readonly preview: string;
}

const PARSE_ALL = { diagnostics: true, toc: true, utf16: true } as const;

const findOptions = (query: FindQuery, scope?: FindScope): Record<string, unknown> => ({
  ...(query.caseSensitive === undefined ? {} : { caseSensitive: query.caseSensitive }),
  ...(query.wholeWord === undefined ? {} : { wholeWord: query.wholeWord }),
  ...(query.limit === undefined ? {} : { limit: query.limit }),
  ...(scope === undefined ? {} : { scope }),
});

const decodeHits = (bytes: Uint8Array): readonly EngineHit[] => {
  const hits = Hits.open(bytes);
  const out: EngineHit[] = [];
  for (let hitIndex = 0; hitIndex < hits.hitCount; hitIndex += 1) {
    const hit = hits.hit(hitIndex);
    const projected = { from: hit.projectedFrom, to: hit.projectedTo };
    const bookId = hits.id(hit.bookIndex);
    const rows = hit.pieces();
    const source: EngineRange[] = [];
    for (let pieceIndex = 0; pieceIndex < rows.length; pieceIndex += 1) {
      const piece = rows.seek(pieceIndex);
      source.push({ from: piece.sourceFrom, to: piece.sourceTo });
    }
    out.push({ bookId, projected, source, preview: hits.preview(hitIndex) });
  }
  return out;
};

export interface LintReport {
  readonly diagnostics: readonly DiagnosticView[];
  readonly usfmVersion: string | null;
  readonly sourceHash: bigint;
  readonly docLen: number;
}

export interface CustomMarker {
  readonly name: string;
  readonly category: string;
}

export interface MalformedCustomMarker {
  readonly name?: string;
  readonly reason: string;
}

export interface GalleyService {
  readonly version: () => EngineVersion;

  readonly setCustomMarkers: (
    markers: readonly CustomMarker[],
    opts?: { readonly relaxZPrefix?: boolean },
  ) => readonly MalformedCustomMarker[];

  /**
   * How a text that is not one of the open project's books lexes: a reference,
   * a review side, a source read for Find or Key terms. Each such text gets the
   * list `markersOf` decides from the text itself, so en_ulb with its `\s5`
   * reads the same beside a project as it does as the project (Will,
   * 2026-10-22; kitchen 0.1.13's per-book lists). The project's books keep the
   * list `setCustomMarkers` installed. Until this is called, every text follows
   * the installed list.
   */
  readonly setTextMarkers: (markersOf: (text: string) => readonly CustomMarker[]) => void;

  readonly analyzeText: (text: string, why?: string) => Analysis;

  readonly analyzeBook: (
    id: string,
    text: string,
    why?: string,
    into?: ObservabilityService,
  ) => Analysis;

  readonly lint: (id: string, why?: string) => LintReport;

  readonly toc: (id: string) => BookToc | undefined;

  readonly tocAll: () => ProjectToc;

  readonly mask: (id: string) => MaskMap | undefined;

  readonly readerMask: (text: string, recipe?: "text" | "verseText") => MaskMap | undefined;

  readonly hash: (text: string) => bigint;

  readonly memoize: (id?: string) => (text: string) => Analysis;

  readonly update: (id: string, text: string) => string;

  readonly updateReference: (id: string, text: string, keepText?: boolean) => string;

  readonly remove: (id: string) => boolean;

  readonly publish: () => FindingsSnapshot;

  readonly find: (id: string, query: FindQuery) => readonly EngineHit[];

  readonly findAll: (query: FindQuery, scope?: FindScope) => readonly EngineHit[];

  readonly settings: () => SousSettingsValues;

  readonly setSettings: (values: SousSettingsValues) => void;

  readonly residentBytes: () => number;

  readonly diff: (
    baseline: string,
    current: string,
    opts?: Partial<DiffOptions>,
  ) => Result.Result<DiffSkeleton, EngineDoorMissing>;

  readonly merge: (
    baseline: string,
    current: string,
    decisions: DecisionMap,
    fallback: MergeSide,
  ) => Result.Result<string, EngineDoorMissing>;

  readonly mergeSplices: (
    baseline: string,
    current: string,
    decisions: DecisionMap,
    fallback: MergeSide,
  ) => Result.Result<readonly MergeSplice[], EngineDoorMissing>;

  readonly formatEdits: (
    text: string,
    opts?: FormatOptions,
  ) => Result.Result<FormatEdits, EngineDoorMissing>;

  readonly skeleton: (id: string, opts?: OverlayOptions) => Skeleton;

  readonly overlay: (targetId: string, sourceId: string, opts?: OverlayOptions) => OverlayEdits;

  readonly targetNodeFor: (
    targetId: string,
    sourceId: string,
    address: BlockAddress,
    opts?: OverlayOptions,
  ) => Equivalent;

  readonly sourceNodeFor: (
    targetId: string,
    sourceId: string,
    address: BlockAddress,
    opts?: OverlayOptions,
  ) => Equivalent;

  readonly changedSinceUpdate: (id: string, text: string) => boolean | undefined;

  readonly wordlessReferences: () => number;

  /** The books the last publish left out because their text is not analyzable (a chapter repeated by a merge), each with why. */
  readonly skippedBooks: () => readonly { readonly id: string; readonly reason: string }[];

  readonly dispose: () => void;
}

export class Galley extends Context.Service<Galley, GalleyService>()("Galley") {}

const engineVersion = (): EngineVersion => ({
  engine: "usfm_galley",
  tag: typeof __GALLEY_TAG__ === "string" ? __GALLEY_TAG__ : "unknown",
  onionFormat: ONION_FORMAT_VERSION,
  sousFormat: SOUS_FORMAT_VERSION,
  findFormat: FIND_FORMAT_VERSION,
  tocFormat: TOC_FORMAT_VERSION,
});

let instantiated = false;

const instantiate = (bytes: Uint8Array): Effect.Effect<void, EngineLoadError> =>
  Effect.try({
    try: () => {
      if (instantiated) return;
      initSync({ module: bytes });
      instantiated = true;
    },
    catch: (cause) => new EngineLoadError({ reason: "initSync refused the wasm module", cause }),
  });

const makeService = (
  handle: GalleyHandle,
  observability: Option.Option<ObservabilityService>,
): GalleyService => {
  const observe = Option.getOrUndefined(observability);
  let revision = 0;

  let live: GalleyHandle | null = handle;

  const dispose = (): void => {
    const held = live;
    live = null;
    held?.free();
  };

  let markersOf: ((text: string) => readonly CustomMarker[]) | undefined;
  const judgedLists = new Map<string, wasmModule.CustomMarkers>();

  /** The `{ customMarkers }` option for a text that is not a project book: its own list, judged once per distinct list. */
  const textMarkers = (text: string): { customMarkers?: wasmModule.CustomMarkers } => {
    if (markersOf === undefined) return {};
    const list = markersOf(text);
    const key = list.map((marker) => `${marker.name}:${marker.category}`).join(",");
    let judged = judgedLists.get(key);
    if (judged === undefined) {
      judged = wasmModule.customMarkers(
        list.map((marker) => ({
          name: marker.name,
          // SAFETY: the engine judges an unknown category word itself and answers it in `malformed`, never a throw.
          category: marker.category as wasmModule.CustomMarkerCategory,
        })),
        { relaxZPrefix: true },
      );
      judgedLists.set(key, judged);
    }
    return { customMarkers: judged };
  };

  /**
   * galley's place doors over one analysis. A book analysis asks its id's
   * doors with `expect` set to its own hash, so galley answers from what it
   * already holds (about 0.03 ms on Psalms) while the id still holds this
   * text, and refuses once the book has moved on or been removed; then, and
   * for every text that is not a project book, the text doors answer (1 to 3 ms).
   */
  const places = (text: string, id: string | undefined, expect: bigint) => {
    const markers = id === undefined ? textMarkers(text) : {};
    const ofText = { utf16: true, ...markers } as const;
    let stale = id === undefined;
    const byId = <T>(ask: (id: string) => T, otherwise: () => T): T => {
      if (stale || id === undefined) return otherwise();
      try {
        return ask(id);
      } catch {
        // Stale (the id holds a newer text) or gone (a project switch removed
        // it): either way the id no longer answers for this text, and the text does.
        stale = true;
        return otherwise();
      }
    };
    const own = { utf16: true, expect } as const;
    return placesOf(text.length, {
      resolve: (address) =>
        byId(
          (book) => handle.resolve(book, address, own),
          () => handle.resolveOf(text, address, ofText),
        ),
      addressAt: (offset) =>
        byId(
          (book) => handle.addressAt(book, offset, own),
          () => handle.addressAtOf(text, offset, ofText),
        ),
      places: () =>
        byId(
          (book) => handle.places(book, own),
          () => handle.placesOf(text, ofText),
        ),
    });
  };

  const parseAnalysis = (
    text: string,
    why: string,
    id?: string,
    into?: ObservabilityService,
  ): Analysis => {
    if (text.includes("\r")) {
      throw new EngineInputError({
        reason: "canonical text is LF; the engine refuses a carriage return",
      });
    }
    const done = (into ?? observe)?.span("galley.parse", undefined, {
      "galley.why": why,
      "galley.text_length": text.length,
      ...(id === undefined ? {} : { "book.id": id }),
    });
    const started = performance.now();
    const dish = deserialize(
      id === undefined
        ? handle.parseText(text, { ...PARSE_ALL, ...textMarkers(text) })
        : (handle.update(id, text), handle.parse(id, PARSE_ALL)),
    );
    const engineMs = Math.round((performance.now() - started) * 1000) / 1000;
    done?.({ "galley.diagnostics": dish.diagnostics.length, "galley.engine_ms": engineMs });
    revision += 1;
    return {
      dish,
      text,
      docLen: text.length,
      sourceHash: dish.sourceHash,
      revision,
      engineMs,
      usfmVersion: declaredVersion(dish),
      attrs: (from, to) => attrList(wasmModule.attrs(text, from, to, { utf16: true })),
      ...places(text, id, dish.sourceHash),
    };
  };

  const analyzeText = (text: string, why = "unnamed"): Analysis => parseAnalysis(text, why);

  const analyzeBook = (
    id: string,
    text: string,
    why = "unnamed",
    into?: ObservabilityService,
  ): Analysis => parseAnalysis(text, why, id, into);

  const lint = (id: string, why = "unnamed"): LintReport => {
    const done = observe?.span("galley.lint", undefined, {
      "galley.why": why,
      "book.id": id,
    });
    const started = performance.now();
    const dish = deserialize(handle.lint(id));
    const diagnostics = [...dish.diagnostics];
    done?.({
      "galley.diagnostics": diagnostics.length,
      "galley.engine_ms": Math.round((performance.now() - started) * 1000) / 1000,
    });
    return {
      diagnostics,
      usfmVersion: declaredVersion(dish),
      sourceHash: dish.sourceHash,
      docLen: dish.sourceLength,
    };
  };

  const toc = (id: string): BookToc | undefined => {
    const one = ProjectToc.open(handle.toc(id, { utf16: true }));
    return one.bookCount === 0 ? undefined : one.book(0);
  };

  const mask = (id: string): MaskMap | undefined => {
    try {
      return MaskMap.open(handle.mask(id, { recipe: "verseText", utf16: true }));
    } catch {
      return undefined;
    }
  };

  const readerMask = (text: string, recipe: "text" | "verseText" = "text"): MaskMap | undefined => {
    try {
      return MaskMap.open(handle.maskOf(text, { recipe, utf16: true, ...textMarkers(text) }));
    } catch {
      return undefined;
    }
  };

  const memoize = (id?: string): ((text: string) => Analysis) => {
    let last: Analysis | undefined;
    return (text: string): Analysis => {
      if (last !== undefined && last.text === text) return last;
      last = id === undefined ? analyzeText(text, "editor") : analyzeBook(id, text, "editor");
      return last;
    };
  };

  const overlayEdits = (
    targetId: string,
    sourceId: string,
    opts?: OverlayOptions,
  ): OverlayEdits => {
    const wire = overlayOptions(opts);
    const held = handle.overlay(targetId, sourceId, wire);
    try {
      return decodeOverlay(readEdits(held), handle.overlayReport(targetId, sourceId, wire));
    } finally {
      held.free();
    }
  };

  const setTextMarkers = (next: (text: string) => readonly CustomMarker[]): void => {
    markersOf = next;
  };

  const setCustomMarkers = (
    markers: readonly CustomMarker[],
    opts?: { readonly relaxZPrefix?: boolean },
  ): readonly MalformedCustomMarker[] => {
    const judged = wasmModule.customMarkers(
      markers.map((marker) => ({
        name: marker.name,
        // SAFETY: the engine judges an unknown category word itself and answers it in `malformed`, never a throw.
        category: marker.category as wasmModule.CustomMarkerCategory,
      })),
      { relaxZPrefix: opts?.relaxZPrefix === true },
    );
    wasmModule.setCustomMarkers(judged);
    observe?.note("galley.extensions", "ready", undefined, {
      "galley.extensions": markers.map((marker) => marker.name).join(",") || "none",
      "galley.extensions_refused": judged.malformed.length,
    });
    return judged.malformed;
  };

  return {
    version: engineVersion,
    setCustomMarkers,
    setTextMarkers,
    analyzeText,
    analyzeBook,
    memoize,
    lint,
    toc,
    mask,
    readerMask,
    hash: (text) => wasmModule.xxh3Text(text),
    tocAll: () => ProjectToc.open(handle.tocAll()),
    find: (id, query) => decodeHits(handle.find(id, query.text, findOptions(query))),
    findAll: (query, scope) =>
      decodeHits(handle.findAll(query.text, findOptions(query, scope ?? "targets"))),
    update: (id, text) => handle.update(id, text),
    updateReference: (id, text, keepText) =>
      handle.updateReference(id, text, { keepText: keepText === true, ...textMarkers(text) }),
    remove: (id) => handle.remove(id),
    publish: () => FindingsSnapshot.open(handle.publish()),
    diff: (baseline, current, opts) => engineDiff(wasmModule, baseline, current, opts),
    merge: (baseline, current, decisions, fallback) =>
      engineMerge(wasmModule, baseline, current, decisions, fallback),
    mergeSplices: (baseline, current, decisions, fallback) =>
      engineMergeSplices(wasmModule, baseline, current, decisions, fallback),
    formatEdits: (text, opts) => engineFormatEdits(wasmModule, text, opts),
    skeleton: (id, opts) => decodeBlockSkeleton(handle.skeleton(id, overlayOptions(opts))),
    overlay: overlayEdits,
    targetNodeFor: (targetId, sourceId, address, opts) =>
      decodeEquivalent(handle.targetNodeFor(targetId, sourceId, address, overlayOptions(opts))),
    sourceNodeFor: (targetId, sourceId, address, opts) =>
      decodeEquivalent(handle.sourceNodeFor(targetId, sourceId, address, overlayOptions(opts))),
    changedSinceUpdate: (id, text) => {
      const changed = handle.changedSinceUpdate(id, text);
      return changed === undefined ? undefined : changed.length > 0;
    },
    wordlessReferences: () => handle.lastWordlessReferences(),
    skippedBooks: () => {
      const reasons = handle.lastSkippedReasons();
      return handle.lastSkippedBooks().map((id, index) => ({ id, reason: reasons[index] ?? "" }));
    },
    settings: () => fromSettings(handle),
    setSettings: (values) => toSettings(handle, values),
    residentBytes: () => handle.residentBytes(),
    dispose,
  };
};

export const GalleyLive = (
  bytes: Uint8Array,
): Layer.Layer<Galley, EngineLoadError | VersionMismatch> =>
  Layer.effect(
    Galley,
    Effect.gen(function* () {
      yield* instantiate(bytes);
      const observability = yield* Effect.serviceOption(Observability);
      const handle = yield* Effect.try({
        try: () => new GalleyHandle(),
        catch: (cause) =>
          new EngineLoadError({ reason: "the engine handle would not open", cause }),
      });
      const service = makeService(handle, observability);
      yield* Effect.addFinalizer(() => Effect.sync(() => service.dispose()));
      return service;
    }),
  );
