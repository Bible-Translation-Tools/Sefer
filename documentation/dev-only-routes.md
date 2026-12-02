# Dev-only routes

Every route that is not in a production build, what it is for, and where to find it. Keep this page current in the usual documentation passes: a route that gains or loses a gate changes a row here in the same change.

## The check

```sh
git grep -n -E "__SEFER_DESIGN__|import.meta.env.DEV" -- src/routes
```

Every file that prints belongs in the table below, and nothing else does.

Two gates, and the difference is where a route can be seen:

- **`__SEFER_DESIGN__`**, the switch `/design` introduced: on under `pnpm dev` AND in `--mode dev` builds, which are the deployed `dev` channel (`https://sefer-dev.bttdev.org`, every push to master) and every CloudflarePreview branch URL (`pnpm branch:preview`). This is the gate for anything to be shown to a product owner. `pnpm verify:design` proves each such surface is absent from production and present in the dev build. A new one adds a sentinel to its page and a row to `SURFACES` in `tools/verify/designBundle.ts`.
- **`import.meta.env.DEV`**: on only under a local `pnpm dev`. For harnesses agents and scripts drive, not for showing anyone.

[The design surface](architecture/design.md) explains why the switch is a Vite `define` and never an env variable. Channels: [release channels](../agents/skills/release-channels/SKILL.md).

## The routes

| Route          | Gate                  | For                                                                                                                                                                                                                            | Show the PO?                              | Deployed URL (`dev` channel)                                                           |
| -------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------- | -------------------------------------------------------------------------------------- |
| `/design`      | `__SEFER_DESIGN__`    | The designer's prototype screens, variants and tweaks                                                                                                                                                                          | Yes, it exists to be shown                | <https://sefer-dev.bttdev.org/design>                                                  |
| `/tutorial`    | `__SEFER_DESIGN__`    | The recorded clips (`documentation/clips`) joined in the browser into one video with a chapter per clip, the captions as steps to jump to, and a "Try it" per clip that opens its starting place over the fixture in a new tab | Yes, testers watch a task and then try it | <https://sefer-dev.bttdev.org/tutorial>; `?clip=<name>` opens one chapter              |
| `/dev/fixture` | `import.meta.env.DEV` | The seeded in-memory `fixtures/small-nt/` for agents and `pnpm verify:launch`                                                                                                                                                  | No                                        | None: local `pnpm dev` only. The dev channel's equivalent for a person is `?fixture=1` |

A `$slug` route cannot be opened cold from a link: a slug is known once the project has been opened in that browser, and an unknown one draws the blank no-project area. The fixture is the exception: with `?fixture=1`, `small-nt` resolves cold (`fixtureFor` in `src/app/shell/slugs.ts`), so `/project/small-nt/book/BAD?fixture=1` opens BAD chapter 2, the synthetic cases, in one step.

Not routes, but also only in `--mode dev` builds: the floating comment panel and the `data-loc` JSX stamps (both `__SEFER_DESIGN__`), and `?fixture=1` (`small-nt`, and `en-ulb-seeded` in the projects list). (The recovery banner's "Don't remind me again" went with the banner on 2026-11-18.)
