/**
 * `pnpm fixture:ulb-zip <out.zip>`: the seeded English ULB New Testament as a
 * zip that Import → From your computer takes, for volunteers who have no dev
 * server. The same books and the same `seeds.json` the dev fixture loads.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";

import { zipSync } from "fflate";

import { applySeeds, parseSeeds } from "../../src/core/fixture/seeds.ts";

const FIXTURE = "fixtures/en-ulb-seeded";
const FOLDER = "en-ulb-seeded";

const out = process.argv[2];
if (out === undefined) {
  console.error("usage: pnpm fixture:ulb-zip <out.zip>");
  process.exit(1);
}

const projectDir = path.join(FIXTURE, "project");
const pristine: Record<string, string> = {};
for (const name of readdirSync(projectDir).sort())
  pristine[name] = readFileSync(path.join(projectDir, name), "utf8");
const seeds = parseSeeds(readFileSync(path.join(FIXTURE, "seeds.json"), "utf8"));

const encoder = new TextEncoder();
const entries: Record<string, Uint8Array> = {};
for (const [name, text] of Object.entries(applySeeds(pristine, seeds)))
  entries[`${FOLDER}/${name}`] = encoder.encode(text);
writeFileSync(out, zipSync(entries, { level: 9 }));
console.log(`${out}: ${Object.keys(entries).length} files, ${seeds.length} seeds`);
