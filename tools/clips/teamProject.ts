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
 * Puts the project on the local WACS as the team's, made new each run with
 * its one commit, and removes the teammates' own copies of it.
 */
export const ensureTeamProject = async (): Promise<void> => {
  const admin = ACCOUNTS.admin;
  const owner = "wa-local";
  const name = "en_ulb";
  const api = `${LOCAL_WACS.contentHost}/api/v1`;
  // A fresh repository each run: a suggestion or a copy from the last run would show in this one.
  for (const repo of [TEAM_REPO, "bob/en_ulb", "alice/en_ulb"])
    await fetch(`${api}/repos/${repo}`, { method: "DELETE", headers: basic(admin) });
  {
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

/** The gateway texts the source-text clips download, copied from WA's WACS once. */
export const GATEWAY = { org: "WA-Catalog", ulb: "es-419_ulb", notes: "es-419_tn" } as const;

/**
 * Copies the Latin American Spanish ULB and Translation Notes from WA's WACS
 * onto the local WACS, where the catalogue's download links point in a
 * `dev:wacs` build, unless they are there already. They are a few megabytes.
 */
export const ensureGateways = async (): Promise<void> => {
  const admin = ACCOUNTS.admin;
  const api = `${LOCAL_WACS.contentHost}/api/v1`;
  const json = { ...basic(admin), "Content-Type": "application/json" };
  const org = await fetch(`${api}/orgs/${GATEWAY.org}`, { headers: basic(admin) });
  if (!org.ok)
    await fetch(`${api}/orgs`, {
      method: "POST",
      headers: json,
      body: JSON.stringify({ username: GATEWAY.org, visibility: "public" }),
    });
  for (const name of [GATEWAY.ulb, GATEWAY.notes]) {
    const there = await fetch(`${api}/repos/${GATEWAY.org}/${name}`, { headers: basic(admin) });
    if (there.ok) continue;
    const copied = await fetch(`${api}/repos/migrate`, {
      method: "POST",
      headers: json,
      body: JSON.stringify({
        clone_addr: `https://content.bibletranslationtools.org/${GATEWAY.org}/${name}`,
        repo_owner: GATEWAY.org,
        repo_name: name,
        service: "git",
      }),
    });
    if (!copied.ok) throw new Error(`could not copy ${name}: ${String(copied.status)}`);
  }
};
