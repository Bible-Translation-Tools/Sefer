import { describe, expect, it } from "vitest";

import type { FindingMessage } from "#core/galley/galley";

import { proofCheckOf } from "./proofreading";

/** Just enough of kitchen's message for `classify`: its id and the params it reads. */
const said = (id: string, params: Record<string, unknown> = {}): FindingMessage =>
  // SAFETY: classify reads only id and params; the rest of a Message is for wording.
  ({ id, params }) as unknown as FindingMessage;

describe("proofCheckOf", () => {
  it("puts verse numbering in Verses and Chapters and markup in USFM, as kitchen scopes them", () => {
    expect(proofCheckOf("onion", "verse-gap")).toMatchObject({
      group: "verses",
      breadth: "verse",
      check: "verse_missing",
      widen: "before",
    });
    expect(proofCheckOf("onion", "chapter-gap")).toMatchObject({ breadth: "chapter" });
    expect(proofCheckOf("onion", "unknown-marker")).toMatchObject({ group: "usfm" });
  });

  it("treats a whole-verse comparison as verse-wide", () => {
    expect(proofCheckOf("sous", "sous.presence.Missing", said("presence.missing"))).toMatchObject({
      group: "verses",
      breadth: "verse",
      check: "verse_missing_source",
    });
  });

  it("sorts the convention channels, and a digit's placement goes to Numbers", () => {
    expect(
      proofCheckOf("sous", "sous.convention.Doubled", said("convention.doubled.bare"))?.group,
    ).toBe("words");
    expect(
      proofCheckOf("sous", "sous.convention.Placement", said("convention.placement.follows.digit")),
    ).toMatchObject({ group: "numbers", check: "digit" });
  });

  it("leaves a hygiene class's line to its own help", () => {
    const check = proofCheckOf(
      "sous",
      "sous.hygiene.DoubleSpace",
      said("hygiene.doubleSpace", { class: "doubleSpace" }),
    );
    expect(check).toMatchObject({ group: "punctuation", code: "sous.hygiene.DoubleSpace" });
    expect(check?.check).toBeUndefined();
  });

  it("leaves out what kitchen does not know", () => {
    expect(proofCheckOf("onion", "no-such-diagnostic")).toBeUndefined();
    expect(proofCheckOf("sous", "sous.convention.Nothing")).toBeUndefined();
  });
});
