// Six short letters from the pristine ULB, with `fixtures/proofreading-demo/seeds.json`
// laid over them: dense enough that every proofreading group shows in a few
// chapters, small enough to read through in a review. One `?raw` per file, as
// `pnpm boundaries` requires.
import php from "../../../fixtures/en-ulb-seeded/project/51-PHP.usfm?raw";
import col from "../../../fixtures/en-ulb-seeded/project/52-COL.usfm?raw";
import firstThess from "../../../fixtures/en-ulb-seeded/project/53-1TH.usfm?raw";
import secondThess from "../../../fixtures/en-ulb-seeded/project/54-2TH.usfm?raw";
import tit from "../../../fixtures/en-ulb-seeded/project/57-TIT.usfm?raw";
import jas from "../../../fixtures/en-ulb-seeded/project/60-JAS.usfm?raw";
import manifest from "../../../fixtures/proofreading-demo/manifest.yaml?raw";
import seedsJson from "../../../fixtures/proofreading-demo/seeds.json?raw";
import { applySeeds, parseSeeds } from "./seeds";

/** The folder the proofreading demo takes under the projects root. */
export const PROOFREADING_DEMO = "proofreading-demo";

/** The six letters and the manifest, by file name, with every seed applied. */
export const proofreadingDemoFiles = (): Record<string, string> =>
  applySeeds(
    {
      "51-PHP.usfm": php,
      "52-COL.usfm": col,
      "53-1TH.usfm": firstThess,
      "54-2TH.usfm": secondThess,
      "57-TIT.usfm": tit,
      "60-JAS.usfm": jas,
      "manifest.yaml": manifest,
    },
    parseSeeds(seedsJson),
  );
