// One `?raw` import per file, not `import.meta.glob`: `pnpm boundaries` lets core
// reach `fixtures/` only through `?raw`.
import file0 from "../../../fixtures/en-ulb-seeded/project/41-MAT.usfm?raw";
import file1 from "../../../fixtures/en-ulb-seeded/project/42-MRK.usfm?raw";
import file2 from "../../../fixtures/en-ulb-seeded/project/43-LUK.usfm?raw";
import file3 from "../../../fixtures/en-ulb-seeded/project/44-JHN.usfm?raw";
import file4 from "../../../fixtures/en-ulb-seeded/project/45-ACT.usfm?raw";
import file5 from "../../../fixtures/en-ulb-seeded/project/46-ROM.usfm?raw";
import file6 from "../../../fixtures/en-ulb-seeded/project/47-1CO.usfm?raw";
import file7 from "../../../fixtures/en-ulb-seeded/project/48-2CO.usfm?raw";
import file8 from "../../../fixtures/en-ulb-seeded/project/49-GAL.usfm?raw";
import file9 from "../../../fixtures/en-ulb-seeded/project/50-EPH.usfm?raw";
import file10 from "../../../fixtures/en-ulb-seeded/project/51-PHP.usfm?raw";
import file11 from "../../../fixtures/en-ulb-seeded/project/52-COL.usfm?raw";
import file12 from "../../../fixtures/en-ulb-seeded/project/53-1TH.usfm?raw";
import file13 from "../../../fixtures/en-ulb-seeded/project/54-2TH.usfm?raw";
import file14 from "../../../fixtures/en-ulb-seeded/project/55-1TI.usfm?raw";
import file15 from "../../../fixtures/en-ulb-seeded/project/56-2TI.usfm?raw";
import file16 from "../../../fixtures/en-ulb-seeded/project/57-TIT.usfm?raw";
import file17 from "../../../fixtures/en-ulb-seeded/project/58-PHM.usfm?raw";
import file18 from "../../../fixtures/en-ulb-seeded/project/59-HEB.usfm?raw";
import file19 from "../../../fixtures/en-ulb-seeded/project/60-JAS.usfm?raw";
import file20 from "../../../fixtures/en-ulb-seeded/project/61-1PE.usfm?raw";
import file21 from "../../../fixtures/en-ulb-seeded/project/62-2PE.usfm?raw";
import file22 from "../../../fixtures/en-ulb-seeded/project/63-1JN.usfm?raw";
import file23 from "../../../fixtures/en-ulb-seeded/project/64-2JN.usfm?raw";
import file24 from "../../../fixtures/en-ulb-seeded/project/65-3JN.usfm?raw";
import file25 from "../../../fixtures/en-ulb-seeded/project/66-JUD.usfm?raw";
import file26 from "../../../fixtures/en-ulb-seeded/project/67-REV.usfm?raw";
import file28 from "../../../fixtures/en-ulb-seeded/project/manifest.yaml?raw";
import seedsJson from "../../../fixtures/en-ulb-seeded/seeds.json?raw";
import { applySeeds, parseSeeds } from "./seeds";

/** The folder the seeded New Testament takes under the projects root. */
export const EN_ULB_SEEDED = "en-ulb-seeded";

const pristine: readonly (readonly [string, string])[] = [
  ["41-MAT.usfm", file0],
  ["42-MRK.usfm", file1],
  ["43-LUK.usfm", file2],
  ["44-JHN.usfm", file3],
  ["45-ACT.usfm", file4],
  ["46-ROM.usfm", file5],
  ["47-1CO.usfm", file6],
  ["48-2CO.usfm", file7],
  ["49-GAL.usfm", file8],
  ["50-EPH.usfm", file9],
  ["51-PHP.usfm", file10],
  ["52-COL.usfm", file11],
  ["53-1TH.usfm", file12],
  ["54-2TH.usfm", file13],
  ["55-1TI.usfm", file14],
  ["56-2TI.usfm", file15],
  ["57-TIT.usfm", file16],
  ["58-PHM.usfm", file17],
  ["59-HEB.usfm", file18],
  ["60-JAS.usfm", file19],
  ["61-1PE.usfm", file20],
  ["62-2PE.usfm", file21],
  ["63-1JN.usfm", file22],
  ["64-2JN.usfm", file23],
  ["65-3JN.usfm", file24],
  ["66-JUD.usfm", file25],
  ["67-REV.usfm", file26],
  ["manifest.yaml", file28],
];

/**
 * The English ULB New Testament with `seeds.json` laid over it, by file name:
 * the 27 books and the manifest.
 */
export const enUlbSeededFiles = (): Record<string, string> =>
  applySeeds(Object.fromEntries(pristine), parseSeeds(seedsJson));
