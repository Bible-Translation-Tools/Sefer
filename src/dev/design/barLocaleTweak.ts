/**
 * "Top bar language": the bar's own labels (the modes, Save, Items to Review)
 * in Spanish or French, the rest of the app untouched, to see how the bar
 * takes longer words (Thomas, 2026-12-09). Waits for the design surface the
 * way `syncChipTweak.ts` does; returns what takes the tweak away again.
 */
const OPTIONS = { English: undefined, Spanish: "es", French: "fr" } as const;

type Choice = (typeof OPTIONS)[keyof typeof OPTIONS];

export function startBarLocaleTweak(choose: (locale: Choice) => void): () => void {
  let release: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let tries = 0;
  const attempt = (): void => {
    // SAFETY: as in syncChipTweak.ts, the design surface installs this handle
    // under `__SEFER_DESIGN__`; the global types it `unknown`.
    const design = globalThis.__sefer?.design as
      | {
          readonly register?: (registration: {
            readonly namespace: string;
            readonly tweaks: readonly {
              readonly key: string;
              readonly label: string;
              readonly kind: "choice";
              readonly options: readonly string[];
            }[];
            readonly onChange: (values: Readonly<Record<string, string>>) => void;
          }) => () => void;
        }
      | undefined;
    if (design?.register === undefined) {
      tries += 1;
      timer = setTimeout(attempt, tries < 100 ? 50 : 500);
      return;
    }
    release = design.register({
      namespace: "barLocale",
      tweaks: [
        {
          key: "language",
          label: "Top bar language",
          kind: "choice",
          options: Object.keys(OPTIONS),
        },
      ],
      onChange: (values) => {
        const name = values["barLocale.language"] ?? "English";
        // SAFETY: `in` has just checked the name is one of OPTIONS\' keys.
        choose(name in OPTIONS ? OPTIONS[name as keyof typeof OPTIONS] : undefined);
      },
    });
  };
  attempt();
  return () => {
    if (timer !== undefined) clearTimeout(timer);
    release?.();
  };
}
