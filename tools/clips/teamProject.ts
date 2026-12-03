// The project the tutorial videos work on: the English ULB New Testament with
// its seeded mistakes (fixtures/en-ulb-seeded), as a person would have it.
// The videos never use the dev fixture, whose small-nt carries a deliberately
// broken book; they bring this project in the way a person does, from WACS
// or from a zip.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { zipSync } from "fflate";

import { applySeeds, parseSeeds } from "../../src/core/fixture/seeds.ts";
import { LOCAL_WACS } from "../../src/core/remote/channels.ts";
import { ACCOUNTS, type Account } from "../wacs/accounts.ts";

const FIXTURE = "fixtures/en-ulb-seeded";

/** Where it lives on the local WACS: the team's organisation, which alice and bob are in. */
export const TEAM_REPO = "wa-local/en_ulb";

/**
 * The project's files. The manifest names an ASV source WA's catalogue does
 * not have, and notes the local WACS does not hold; Sefer would say so over
 * the video, which is about something else, so they are left out.
 */
const files = (): Record<string, string> => {
  const dir = path.join(FIXTURE, "project");
  const pristine: Record<string, string> = {};
  for (const name of readdirSync(dir).sort())
    pristine[name] = readFileSync(path.join(dir, name), "utf8");
  const seeds = parseSeeds(readFileSync(path.join(FIXTURE, "seeds.json"), "utf8"));
  const out = applySeeds(pristine, seeds);
  const manifest = out["manifest.yaml"];
  if (manifest !== undefined)
    out["manifest.yaml"] = manifest
      .replace(/\n {2}relation:\n(?: {4}.*\n)+/u, "\n")
      .replace(/\n {2}source:\n(?: {4}.*\n)+/u, "\n");
  return out;
};

let zipped: string | undefined;

/** The project as a zip, made once per run. */
export const projectZip = (): string => {
  if (zipped !== undefined) return zipped;
  const encoder = new TextEncoder();
  const entries: Record<string, Uint8Array> = {};
  for (const [name, text] of Object.entries(files()))
    entries[`en-ulb/${name}`] = encoder.encode(text);
  zipped = path.join(mkdtempSync(path.join(tmpdir(), "sefer-clip-")), "en-ulb.zip");
  writeFileSync(zipped, zipSync(entries, { level: 9 }));
  return zipped;
};

const basic = (account: Account): Record<string, string> => ({
  Authorization: `Basic ${Buffer.from(`${account.username}:${account.password}`).toString("base64")}`,
});

/**
 * Puts the project on the local WACS as the team's, once. A repository that
 * a video changed is set back: its history is replaced by the one commit.
 */
export const ensureTeamProject = async (): Promise<void> => {
  const admin = ACCOUNTS.admin;
  const owner = "wa-local";
  const name = "en_ulb";
  const api = `${LOCAL_WACS.contentHost}/api/v1`;
  const exists = await fetch(`${api}/repos/${TEAM_REPO}`, { headers: basic(admin) });
  if (!exists.ok) {
    const made = await fetch(`${api}/orgs/${owner}/repos`, {
      method: "POST",
      headers: { ...basic(admin), "Content-Type": "application/json" },
      body: JSON.stringify({ name, private: false, default_branch: "master" }),
    });
    if (!made.ok) throw new Error(`could not make ${TEAM_REPO}: ${String(made.status)}`);
  }
  const dir = mkdtempSync(path.join(tmpdir(), "sefer-team-"));
  for (const [file, text] of Object.entries(files())) writeFileSync(path.join(dir, file), text);
  const git = (...args: string[]): void => {
    execFileSync("git", args, { cwd: dir, stdio: "ignore" });
  };
  git("init", "-q", "-b", "master");
  git("add", ".");
  git(
    "-c",
    "user.name=Ana",
    "-c",
    "user.email=ana@example.org",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-q",
    "-m",
    "English ULB New Testament",
  );
  const host = new URL(LOCAL_WACS.contentHost);
  const url = `${host.protocol}//${admin.username}:${admin.password}@${host.host}/${TEAM_REPO}.git`;
  git("push", "-q", "--force", url, "master");
};
