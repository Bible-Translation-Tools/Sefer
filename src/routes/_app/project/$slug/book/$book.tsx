import { createFileRoute } from "@tanstack/solid-router";
import { Show, createEffect, untrack } from "solid-js";

import { m } from "#app/paraglide/messages";
import { useShell } from "#app/ProjectContext";
import { REFERENCE_WIDTH } from "#app/settings";
import { DelayedSpinner, Resizable, cx } from "#app/ui/primitives";
import { AlignedProvider } from "#app/ui/workspace/aligned";
import { EditorPanel } from "#app/ui/workspace/EditorPanel";
import { ReferenceColumn } from "#app/ui/workspace/ReferenceColumn";

function BookPage(props: { readonly root: string; readonly bookId: string }) {
  const shell = useShell();
  const referenceInitial = untrack(() => shell.referenceWidth());

  createEffect(
    () => ({ root: props.root, bookId: props.bookId }),
    ({ root, bookId }) => {
      // An effect's callback is untracked in Solid 2: a deliberate one-time question, said with untrack.
      const open = untrack(() => shell.project()?.root);
      const opened = open === root ? Promise.resolve() : untrack(() => shell.openProject(root));
      void opened.then(() => shell.focus(bookId));
    },
  );

  return (
    <main
      // No bottom padding on the page: the reference, bare on it, scrolls to the
      // window's edge rather than stopping short; the editor card keeps its 24px.
      class="flex h-full min-h-0 min-w-0 flex-col gap-3 bg-surface-canvas px-6 pt-6"
    >
      <Show
        when={shell.focused()}
        fallback={
          <div class="h-full" data-opening={props.bookId}>
            <DelayedSpinner />
          </div>
        }
      >
        {(book) => (
          <>
            {/* One white surface. Joined, only the heart language is on
                screen, in its editor panel; split, the reference sits to its
                left, bare on the page, under one language-and-text dropdown.

                NO aligned group: each side scrolls on its own, and the
                gateways catch up when the reader clicks in the heart language
                — the caret's paired-verse reveal in each pane. Provided as
                `null`: none, said explicitly. */}
            <AlignedProvider value={null}>
              <div class={cx("flex min-h-0 w-full flex-1", !shell.referenceSplit() && "pb-6")}>
                <Show when={shell.referenceSplit()} fallback={<EditorPanel book={book()} />}>
                  <Resizable.Root
                    class="min-h-0 min-w-0 flex-1"
                    onSizesChange={(sizes) => {
                      const first = sizes[0];
                      if (first !== undefined) shell.setReferenceWidth(first);
                    }}
                  >
                    {/* The reference: no border, no surface, straight on the
                        page — only the editor beside it is a panel. 12px down,
                        the editor bar's own padding (its 2px rule is under it),
                        so the picker, the bar and Hide books share a middle. */}
                    <Resizable.Panel
                      initialSize={referenceInitial}
                      minSize={REFERENCE_WIDTH.min}
                      maxSize={REFERENCE_WIDTH.max}
                      maxPixels={referenceCeiling}
                      class="flex min-w-0 flex-col pe-6 pt-3"
                    >
                      <ReferenceColumn />
                    </Resizable.Panel>
                    {/* The editor's left border IS the handle: an edge handle,
                        nudged 1px so its 2px line lies exactly over the border
                        it lights up. */}
                    <Resizable.Handle
                      edge
                      class="translate-x-px"
                      label={m.refine_resize_reference()}
                    />
                    <Resizable.Panel class="flex min-w-0 flex-col pb-6" minPixels={editorFloor}>
                      <EditorPanel book={book()} split />
                    </Resizable.Panel>
                  </Resizable.Root>
                </Show>
              </div>
            </AlignedProvider>
          </>
        )}
      </Show>
    </main>
  );
}

/**
 * A panel's width for `measure` (a `--editor-measure*` property, in `ch` of
 * the editor's own font) plus `sides` of fixed room: the text's padding, the
 * panel's own and the scrollbar. Measured, not computed: `ch` belongs to
 * whichever font the editor is showing. The split stops the handle at these
 * rather than letting the text scroll sideways (Thomas, 2026-11-16).
 */
const measured = (measure: string, sides: string): number => {
  const probe = document.createElement("div");
  probe.className = "cm-mode-regular";
  probe.style.cssText = "position:absolute;visibility:hidden;pointer-events:none";
  const content = document.createElement("div");
  content.className = "cm-content";
  content.style.cssText = `width:calc(var(${measure}) + ${sides});padding:0;margin:0;min-width:0;max-width:none`;
  probe.append(content);
  (document.querySelector(".cm-host") ?? document.body).append(probe);
  const width = content.getBoundingClientRect().width;
  probe.remove();
  return Math.ceil(width);
};
/** The editor: its text's 3rem a side, the scrollbar inside the end one. 30–60ch. */
const editorFloor = (): number => measured("--editor-measure-min", "6rem");
/**
 * The reference: no floor of its own — it is what gives way when the two do
 * not fit (Thomas, 2026-11-16). No side padding on its text (Thomas, 2026-11-16); the column's 1.5rem end padding, the scrollbar. */
const REFERENCE_SIDES = "1.5rem + 12px";
const referenceCeiling = (): number => measured("--editor-measure", REFERENCE_SIDES);

export const Route = createFileRoute("/_app/project/$slug/book/$book")({
  head: () => ({ meta: [{ title: m.page_title({ page: m.page_book() }) }] }),
  component: () => {
    const params = Route.useParams();
    const shell = useShell();
    return (
      <BookPage root={shell.project()?.root ?? ""} bookId={decodeURIComponent(params().book)} />
    );
  },
});
