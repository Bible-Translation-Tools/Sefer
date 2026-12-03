import { useNavigate, useRouterState } from "@tanstack/solid-router";
import { chaptersAddress, introAddress } from "@wycliffeassociates/sefer-text/location/address";
import ArrowRight from "lucide-solid/icons/arrow-right";
import ChevronDown from "lucide-solid/icons/chevron-down";
import Library from "lucide-solid/icons/library";
import Plus from "lucide-solid/icons/plus";
import { Show, createEffect, createSignal } from "solid-js";

import { onboarding } from "../../onboarding";
import { m } from "../../paraglide/messages";
import { useShell } from "../../ProjectContext";
import { shellKeys } from "../../settings";
import { Badge, Button, Coachmark } from "../primitives";
import { chaptersOf, type ChapterTile } from "./BookChapters";
import { BookPicker } from "./BookPicker";
import { projectLanguage, projectName } from "./project";
import { typedChapter } from "./typedPlace";

type Shell = ReturnType<typeof useShell>;

export function openChapter(shell: Shell, id: string, chapter: ChapterTile): void {
  if (shell.focused()?.id === id) shell.showChapter(chapter.index);
  else if (chapter.intro) shell.showReference(introAddress(id));
  else shell.showReference(chaptersAddress(id, chapter.index));
}

export function currentChapter(shell: Shell): number | undefined {
  const clipped = shell.chapter();
  if (clipped !== null) return clipped;
  const project = shell.project();
  const book = shell.focused();
  if (project === undefined || book === undefined) return undefined;
  const held = shell.lastLocation(project.root);
  return held?.bookId === book.id ? held.at : undefined;
}

export function ProjectSidebar() {
  const shell = useShell();
  const navigate = useNavigate();
  const focused = (id: string): boolean => shell.focused()?.id === id;

  const take = (query: string, first: string | undefined): boolean => {
    const place = typedChapter(shell.location, query);
    if (place !== undefined) shell.showReference(place);
    else if (first !== undefined)
      void navigate({
        to: "/project/$slug/book/$book",
        params: { slug: shell.slug(), book: encodeURIComponent(first) },
      });
    else return false;
    return true;
  };

  /**
   * Keeps the open book in sight in the list. When the editor opens a book or
   * the panel comes back, the book's row goes near the TOP, with about two
   * rows above it, so the neighbouring books still show. A chapter move inside
   * the same book only brings its tile into view if it has left it
   * (`nearest`), so reading down a book does not keep jerking the list.
   */
  const [list, setList] = createSignal<HTMLElement>();
  /** Rows above the open book: two 48px rows. */
  const LEAD_IN = 96;
  let placed: string | undefined;
  createEffect(
    () => ({
      nav: list(),
      book: shell.focused()?.id,
      chapter: currentChapter(shell),
      showing: shell.sidebarShowing(),
    }),
    ({ nav, book, showing }) => {
      if (nav === undefined || book === undefined || !showing) {
        placed = undefined;
        return;
      }
      // After the frame that draws the unfolded book's tiles.
      requestAnimationFrame(() => {
        const row = nav.querySelector<HTMLElement>(`[data-book="${book}"]`);
        if (row === null) return;
        if (placed !== book) {
          placed = book;
          const offset = row.getBoundingClientRect().top - nav.getBoundingClientRect().top;
          nav.scrollTop = Math.max(0, nav.scrollTop + offset - LEAD_IN);
          return;
        }
        nav
          .querySelector<HTMLElement>(`[data-book="${book}"] ~ ol [data-current]`)
          ?.scrollIntoView({ block: "nearest" });
      });
    },
  );

  return (
    <div
      class="flex h-full flex-col border-e border-sidebar-border bg-surface-primary"
      data-testid="sidebar"
    >
      <ProjectControl />

      <Show
        when={shell.project()}
        fallback={
          <div
            data-testid="sidebar-empty"
            class="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-8 text-center text-small text-on-surface-tertiary"
          >
            <Library size={32} strokeWidth={1.5} aria-hidden="true" />
            <p>{m.workspace_when_your_translation_project_is()}</p>
          </div>
        }
      >
        {(project) => (
          <BookPicker
            books={project().books.map((book) => book.id)}
            // The grid starts at chapter 1: no Intro tile. Open question for the
            // developer — see planning/items/2026-10-19-intro-tile-in-the-chapter-grid.mdx.
            chapters={(id) => chaptersOf(shell, id).filter((chapter) => !chapter.intro)}
            openByDefault={focused}
            marked={focused}
            chosen={(id, chapter) => focused(id) && currentChapter(shell) === chapter.index}
            onChapter={(id, chapter) => openChapter(shell, id, chapter)}
            onTake={take}
            bookTestId={(id) => `sidebar-book-${id}`}
            chapterTestId={(chapter) => `chapter-tile-${chapter.intro ? "intro" : chapter.label}`}
            listRef={setList}
          >
            <Show when={shell.services.settings.get(shellKeys(shell.services.settings).techMode)}>
              <Button
                variant="tertiary"
                size="sm"
                class="mt-2 w-full"
                data-testid="add-book"
                icon={<Plus aria-hidden="true" />}
                onClick={() => {
                  void navigate({ to: "/migrate", search: { into: project().root } });
                }}
              >
                {m.workspace_add_a_book()}
              </Button>
            </Show>
          </BookPicker>
        )}
      </Show>

      <Show when={shell.updateAvailable()}>
        <footer class="border-t border-sidebar-border p-4">
          <Badge tone="brand">{m.workspace_update_available()}</Badge>
        </footer>
      </Show>
    </div>
  );
}

export function ProjectControl() {
  const navigate = useNavigate();
  const shell = useShell();
  const path = useRouterState({ select: (state) => state.location.pathname });
  const choosing = (): boolean => path() === "/" || path().startsWith("/start");

  return (
    <div class="px-4 pt-4 pb-2">
      <Show
        when={shell.project()}
        fallback={
          <Coachmark
            show={onboarding.step("workspace") === "find"}
            title={m.onboarding_find_title()}
            body={m.onboarding_find_body()}
            class="flex w-full"
            testId="onboarding-find"
          >
            <button
              type="button"
              data-testid="sidebar-project"
              class="flex w-full cursor-pointer items-center gap-3 rounded-2xl border border-brand bg-brand-light p-4 text-start text-brand transition-colors hover:bg-button-primary-surface hover:text-button-primary-on-surface"
              onClick={() => void navigate({ to: "/projects" })}
            >
              <span class="flex min-w-0 flex-1 flex-col gap-1 leading-normal">
                <span class="block truncate text-h4 leading-normal font-bold">
                  {m.workspace_find_a_project()}
                </span>
                <span class="block truncate text-body leading-normal">
                  {m.common_projects_available_on_wacs()}
                </span>
              </span>
              <ArrowRight size={20} aria-hidden="true" class="shrink-0" />
            </button>
          </Coachmark>
        }
      >
        <button
          type="button"
          data-testid="sidebar-project"
          data-current={choosing() ? "" : undefined}
          class="flex h-16 w-full cursor-pointer items-center gap-2 rounded-2xl border bg-surface-primary px-4 text-start transition-colors hover:bg-sidebar-surface-hover data-current:border-brand data-current:bg-brand-light not-data-current:border-surface-border"
          onClick={() => void navigate({ to: "/projects" })}
        >
          {/* "Project:" over the project's language and tag. */}
          <span class="min-w-0 flex-1">
            <span class="block truncate text-smallest text-on-surface-secondary">
              {m.sidebar_project_label()}
            </span>
            <span
              class="block truncate text-small font-semibold text-on-surface-primary"
              data-keep-case
            >
              {projectLanguage(shell.project()) || projectName(shell.project())}
            </span>
          </span>
          <ChevronDown aria-hidden="true" class="size-5 shrink-0 text-on-surface-primary" />
        </button>
      </Show>
    </div>
  );
}
