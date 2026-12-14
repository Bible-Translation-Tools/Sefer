import type { EditorBook } from "@wycliffeassociates/sefer-editor";
import PanelLeftClose from "lucide-solid/icons/panel-left-close";
import PanelLeftOpen from "lucide-solid/icons/panel-left-open";
import Search from "lucide-solid/icons/search";
import { Show, createEffect, createSignal } from "solid-js";

import { m } from "#app/paraglide/messages";

import { useShell } from "../../ProjectContext";
import { BookEditor } from "../BookEditor";
import { openFind } from "../find/findState";
import { Button, cx } from "../primitives";
import { BookTitle, BookTools } from "./Toolbar";

/**
 * The editor: the heart language, the only text that can be edited, a white
 * panel on the grey page, with no outline.
 * Over the text, one bar: the book and chapter on the left, and flush right
 * search, "Show reference" (the only way to the gateways — joined, there is
 * none on screen) and the book's ⋯ menu, which holds the Show USFM and Form
 * Mode switches and Match formatting from source. Undo and Redo are in the app
 * bar; Findings in its More menu.
 * Split, its left border is the resize handle's line.
 */
export function EditorPanel(props: {
  readonly book: EditorBook;
  readonly split?: boolean;
  /** False leaves out Show/Hide resources: a screen whose right side is its own (Findings). */
  readonly reference?: boolean;
}) {
  const shell = useShell();
  const [panel, setPanel] = createSignal<HTMLElement | undefined>(undefined, {
    name: "editorPanel",
  });
  // The bar's sides are MEASURED from the text's own edges: whatever moves
  // the text (a gutter, the scrollbar, the column centring in a wider
  // panel), the book's name sits over its first letter (Thomas, 2026-11-16).
  createEffect(
    () => panel(),
    (section) => {
      if (section === undefined) return;
      const place = (): void => {
        const content = section.querySelector<HTMLElement>(".cm-content");
        if (content === null) return;
        const box = section.getBoundingClientRect();
        const text = content.getBoundingClientRect();
        const style = getComputedStyle(content);
        const start = text.left + Number.parseFloat(style.paddingLeft) - box.left;
        const end = box.right - (text.right - Number.parseFloat(style.paddingRight));
        section.style.setProperty("--text-start", `${Math.max(0, start)}px`);
        section.style.setProperty("--text-end", `${Math.max(0, end)}px`);
      };
      const watch = new ResizeObserver(place);
      watch.observe(section);
      // The editor mounts after the panel: watch for its content once, then
      // stop (typing must not re-measure). A remount (another book) re-runs
      // through `keyed` below, which replaces the content element.
      let seen: Element | null = null;
      const mounted = new MutationObserver(() => {
        const content = section.querySelector(".cm-content");
        if (content === null || content === seen) return;
        if (seen !== null) watch.unobserve(seen);
        seen = content;
        watch.observe(content);
        place();
      });
      mounted.observe(section, { childList: true, subtree: true });
      place();
      return () => {
        watch.disconnect();
        mounted.disconnect();
      };
    },
  );
  return (
    <section
      ref={setPanel}
      aria-label={m.refine_editor_label()}
      data-testid="refine-editor"
      // The page is grey; only the editor and the book menu are white. No
      // outline: the white is the edge. Line by line's own verse boxes sit
      // on the white.
      // As wide as the text and no wider: it fits its content, the ruler
      // below, which is 60ch of the editor's font (a width set here, in the
      // interface's font, could not match it).
      // Split, it sits in a column and grows DOWN (`flex-1`); alone, it
      // sits in a row, where `flex-1` would grow it across, so it keeps its
      // width there (`flex-none`) and the row's stretch gives it the height.
      class={cx(
        "mx-auto flex min-h-0 w-fit max-w-full flex-col rounded-lg bg-surface-primary",
        props.split === true ? "flex-1" : "flex-none",
      )}
    >
      {/* 12px top and bottom; each side lines up with the text's own edge
          (`--text-start`/`--text-end`, measured above; 3rem until then). The row is as wide as the
          panel and adds nothing to it (`w-0 min-w-full`): the text's 60ch
          sets the panel's width, and the bar fits inside it (Thomas,
          2026-11-16). */}
      {/* A rule under the bar in every view, line by line included: the
          panel's own 2px outline colour. */}
      <div class="shrink-0 border-b-2 border-surface-border ps-(--text-start,3rem) pe-(--text-end,3rem)">
        <div class="flex w-0 min-w-full items-center gap-controls py-3">
          {/* Where the reader is: the book and its chapter. */}
          <BookTitle />
          <span class="ms-auto" />
          {/* The Find box's way in from the page: one press opens it. */}
          <Button
            variant="tertiary"
            data-testid="refine-search"
            onClick={() => openFind("", undefined)}
          >
            <Search aria-hidden="true" />
            {m.refine_search_words()}
          </Button>
          <Show when={props.reference !== false}>
            <Button
              variant="tertiary"
              data-testid="refine-reference"
              onClick={() => shell.setReferenceSplit(props.split !== true)}
            >
              <Show when={props.split === true} fallback={<PanelLeftOpen aria-hidden="true" />}>
                <PanelLeftClose aria-hidden="true" />
              </Show>
              {props.split === true ? m.refine_hide_reference() : m.refine_show_reference()}
            </Button>
          </Show>
          {/* The view switches and Match formatting are in the ⋯ menu (Thomas, 2026-12-10). */}
          <BookTools
            reference={
              props.reference === false
                ? undefined
                : { shown: props.split === true, set: (on) => shell.setReferenceSplit(on) }
            }
          />
        </div>
      </div>
      {/* The panel's width, in every view (Will, 2026-11-17): a zero-height
          ruler 60ch of the editor's reading font wide, plus the text's 3rem a
          side less the scrollbar, as `.cm-mode-regular .cm-content` has it.
          `w-fit` hugs this, and the editor below adds nothing to that width
          (`w-0 min-w-full`), so USFM's long lines no longer widen the panel. */}
      <div
        aria-hidden="true"
        class="h-0 max-w-full"
        style={{
          "font-family": "var(--font-scripture)",
          "font-size": "var(--editor-font-size, 18px)",
          width: "calc(var(--editor-measure) + 6rem - 12px)",
        }}
      />
      {/* No side padding: the scroller runs to the panel's edge, so its
          scrollbar sits flush right; the text keeps its own inset (editor.css). */}
      <div class="flex min-h-0 w-0 min-w-full flex-1 flex-col">
        <Show when={props.book.id} keyed>
          <BookEditor book={props.book} />
        </Show>
      </div>
    </section>
  );
}
