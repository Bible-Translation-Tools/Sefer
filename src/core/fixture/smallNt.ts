import { FileSystem, Layer } from "effect";

import psalms from "../../../fixtures/small-nt/19-PSA.usfm?raw";
import philemon from "../../../fixtures/small-nt/58-PHM.usfm?raw";
import thirdJohn from "../../../fixtures/small-nt/65-3JN.usfm?raw";
import jude from "../../../fixtures/small-nt/66-JUD.usfm?raw";
import malformed from "../../../fixtures/small-nt/99-BAD.usfm?raw";
import { MemoryFileSystemLive, type MemorySeed } from "../fileSystem/memory";
import { EN_ULB_SEEDED, enUlbSeededFiles } from "./enUlbSeeded";
import { PROOFREADING_DEMO, proofreadingDemoFiles } from "./proofreadingDemo";

export const SMALL_NT = "small-nt";

export const SMALL_NT_ROOT = "/small-nt";

const smallNtSeed = (): MemorySeed => ({
  [`${SMALL_NT_ROOT}/19-PSA.usfm`]: psalms,
  [`${SMALL_NT_ROOT}/58-PHM.usfm`]: philemon,
  [`${SMALL_NT_ROOT}/65-3JN.usfm`]: thirdJohn,
  [`${SMALL_NT_ROOT}/66-JUD.usfm`]: jude,
  [`${SMALL_NT_ROOT}/99-BAD.usfm`]: malformed,
});

export const smallNtFileNames = (): readonly string[] =>
  Object.keys(smallNtSeed())
    .map((path) => path.slice(SMALL_NT_ROOT.length + 1))
    .sort();

export const FixtureFileSystemLive: Layer.Layer<FileSystem.FileSystem> =
  MemoryFileSystemLive(smallNtSeed());

/**
 * small-nt at its own root, and beside it, as an ordinary project in the
 * projects folder, the English ULB New Testament with its seeded mistakes:
 * enough text for the checks that compare a place with the rest of the project.
 */
/** Every project the fixture holds, so each can be opened straight from its address. */
export const fixtureRoots = (projectsRoot: string): readonly string[] => [
  SMALL_NT_ROOT,
  `${projectsRoot}/${EN_ULB_SEEDED}`,
  `${projectsRoot}/${PROOFREADING_DEMO}`,
];

export const fixtureFileSystem = (projectsRoot: string): Layer.Layer<FileSystem.FileSystem> => {
  const ulb: Record<string, string> = {};
  for (const [name, text] of Object.entries(enUlbSeededFiles()))
    ulb[`${projectsRoot}/${EN_ULB_SEEDED}/${name}`] = text;
  for (const [name, text] of Object.entries(proofreadingDemoFiles()))
    ulb[`${projectsRoot}/${PROOFREADING_DEMO}/${name}`] = text;
  return MemoryFileSystemLive({ ...smallNtSeed(), ...ulb });
};
