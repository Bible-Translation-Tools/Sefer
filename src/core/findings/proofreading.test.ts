import { describe, expect, it } from "vitest";

import { proofCheckOf } from "./proofreading";

describe("proofCheckOf", () => {
  it("puts verse numbering in Verses and Chapters, chapter-wide, and markup in USFM", () => {
    expect(proofCheckOf("onion", "verse-gap")).toMatchObject({
      group: "verses",
      breadth: "chapter",
      check: "verse_missing",
      widen: "before",
    });
    expect(proofCheckOf("onion", "unknown-marker")).toMatchObject({ group: "usfm" });
  });

  it("treats a whole-verse comparison as verse-wide", () => {
    expect(proofCheckOf("sous", "sous.length-proportionality")).toMatchObject({
      group: "completeness",
      breadth: "verse",
    });
    expect(proofCheckOf("sous", "sous.presence.Missing")?.group).toBe("verses");
  });

  it("sorts the convention channels, and a digit's placement goes to Numbers", () => {
    expect(proofCheckOf("sous", "sous.convention.Doubled")?.group).toBe("words");
    expect(proofCheckOf("sous", "sous.convention.ExactNeighbor")?.group).toBe("punctuation");
    expect(proofCheckOf("sous", "sous.convention.Rarity")?.group).toBe("characters");
    expect(
      proofCheckOf("sous", "sous.convention.Placement", "convention.placement.inside")?.group,
    ).toBe("numbers");
  });

  it("reads a hygiene finding by its message", () => {
    expect(proofCheckOf("sous", "sous.hygiene.ConflictMarker", "hygiene.conflict")).toMatchObject({
      group: "characters",
      check: "conflict",
    });
  });

  it("leaves an unknown channel out", () => {
    expect(proofCheckOf("sous", "sous.convention.Nothing")).toBeUndefined();
  });
});
