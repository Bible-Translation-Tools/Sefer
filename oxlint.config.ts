import solidV2 from "eslint-plugin-solid/configs/v2";
import { defineConfig } from "oxlint";

// What `src/core` may not import. The layer aliases are tsconfig `paths`
// (`#app/*` …); `pnpm boundaries` resolves them and is the authoritative check.
const CORE_FORBIDDEN = [
  "solid-js",
  "solid-js/*",
  "@solidjs/*",
  "@tanstack/*",
  "@tauri-apps/*",
  "@codemirror/*",
  "isomorphic-git",
  "isomorphic-git/*",
  "#app/**",
  "#dev/**",
  "@wycliffeassociates/sefer-editor",
  "@wycliffeassociates/sefer-editor/*",
  "@corvu-next/**",
  "@ui-sdk/**",
];
const CORE_MESSAGE =
  "Core stays framework and host independent; depend on a core contract instead. `pnpm boundaries` is the authoritative check.";

// The UI component libraries, which only `src/app/ui/primitives/` may import.
// `**`, not `*`: the pattern has to reach deep entries like `@ui-sdk/solid/slider`.
const UI_LIBRARIES = ["@corvu-next/**", "@ui-sdk/**"];
const UI_LIBRARIES_MESSAGE =
  "corvu and ui-sdk live only inside src/app/ui/primitives/; import the primitive from #app/ui/primitives instead.";

export default defineConfig({
  jsPlugins: ["eslint-plugin-solid", "./tools/oxlint/anti-slop/index.ts"],
  ignorePatterns: [
    "node_modules",
    "dist",
    "src-tauri/target",
    "src-tauri/gen",
    "**/*.gen.*",
    "pnpm-lock.yaml",
    // The planning site has its own tooling (astro check); see planning/README.md.
    "planning",
  ],
  settings: solidV2.settings,
  rules: {
    ...solidV2.rules,
    "anti-slop/no-module-mocking": "error",
    "anti-slop/require-safety-comment-for-type-assertion": "error",
  },
  overrides: [
    {
      // One front door for evidence: app code writes `operation` / `span` /
      // `note` into the ring, and a `console.*` call is a hole the ring never
      // sees. Tests may print; the console renderer below is the exception.
      files: ["src/**/*.{ts,tsx}"],
      rules: { "no-console": "error" },
    },
    {
      // The console stream and the dev alarm: the ring's own renderer to the
      // console, which is the one place printing IS the job.
      files: ["src/platform/observability.ts", "src/**/*.test.{ts,tsx}"],
      rules: { "no-console": "off" },
    },
    {
      // The component libraries are the primitives' business: a screen imports
      // `#app/ui/primitives`, so swapping a library is a change to those files
      // alone (documentation/architecture/ui.md).
      files: ["src/**/*.{ts,tsx}"],
      rules: {
        "no-restricted-imports": [
          "error",
          { patterns: [{ group: UI_LIBRARIES, message: UI_LIBRARIES_MESSAGE }] },
        ],
      },
    },
    {
      files: ["src/app/ui/primitives/**/*.{ts,tsx}"],
      rules: { "no-restricted-imports": "off" },
    },
    {
      files: ["src/core/**/*.{ts,tsx}"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              {
                group: [...CORE_FORBIDDEN, "#platform/**"],
                message: CORE_MESSAGE,
              },
            ],
          },
        ],
        "no-restricted-globals": [
          "error",
          {
            name: "window",
            message: "Core must run in Node; take a core port instead of a DOM global.",
          },
          {
            name: "document",
            message: "Core must run in Node; take a core port instead of a DOM global.",
          },
          {
            name: "navigator",
            message: "Core must run in Node; take a core port instead of a DOM global.",
          },
          {
            name: "localStorage",
            message: "Core must run in Node; take a core port instead of a DOM global.",
          },
          {
            name: "sessionStorage",
            message: "Core must run in Node; take a core port instead of a DOM global.",
          },
          {
            name: "fetch",
            message: "Core must run in Node; take a core port instead of a host global.",
          },
        ],
      },
    },
    {
      // A core test is Node's own program and may build its fixtures with the
      // Node platform layers (`#platform/node/…`) — the same exemption
      // `pnpm boundaries` gives it. Everything else stays forbidden.
      files: ["src/core/**/*.test.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          { patterns: [{ group: CORE_FORBIDDEN, message: CORE_MESSAGE }] },
        ],
      },
    },
  ],
});
