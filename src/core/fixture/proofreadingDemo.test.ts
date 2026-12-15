import { expect, test } from "vitest";

import { proofreadingDemoFiles } from "./proofreadingDemo";

test("every proofreading-demo seed finds its text", () => {
  const files = proofreadingDemoFiles();
  expect(Object.keys(files)).toHaveLength(7);
  expect(files["60-JAS.usfm"]).toContain("tame the the tongue");
});
