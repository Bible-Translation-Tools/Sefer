import { Outlet, createFileRoute, useRouterState } from "@tanstack/solid-router";
import { Show, onCleanup, untrack } from "solid-js";

import { installCommandKeys } from "#app/commands";
import { m } from "#app/paraglide/messages";
import { readyShell, useShell, useShellState } from "#app/ProjectContext";
import { SIDEBAR_WIDTH } from "#app/settings";
import { CommandPalette } from "#app/ui/CommandPalette";
import { ImportDocumentDialog } from "#app/ui/import/ImportDocumentDialog";
import { HiddenWarningsDialog } from "#app/ui/panels/HiddenWarnings";
import { PageDoor, Resizable, Toaster, cx } from "#app/ui/primitives";
import { BookNamesDialog } from "#app/ui/rules/BookNames";
import { ChapterLabelsDialog } from "#app/ui/rules/ChapterLabels";
import { AppBar } from "#app/ui/workspace/AppBar";
import { BackToEditor } from "#app/ui/workspace/BackToEditor";
import { VersionTabs } from "#app/ui/workspace/ChangesHistorySidebar";
import { ProjectSidebar } from "#app/ui/workspace/ProjectSidebar";
import { useScreen } from "#app/ui/workspace/screen";
import { SidebarButton } from "#app/ui/workspace/SidebarButton";
import { sidebarClaim } from "#app/ui/workspace/sidebarSlot";

function WorkspacePage(props: {
  readonly tabs: ReturnType<ReturnType<typeof useScreen>["versionsTab"]> | undefined;
}) {
  return (
    <PageDoor value={() => <BackToEditor />}>
      <div class="flex h-full min-w-0 flex-col bg-surface-primary">
        <Show when={props.tabs}>
          {(active) => (
            <div class="shrink-0 border-b border-surface-border px-4">
              <VersionTabs active={active()} inline />
            </div>
          )}
        </Show>
        <div class="min-h-0 min-w-0 flex-1 overflow-y-auto">
          <Outlet />
        </div>
      </div>
    </PageDoor>
  );
}

function Workspace() {
  const shell = useShell();
  const path = useRouterState({ select: (state) => state.location.pathname });
  // Never on `/`, `/projects` or `/migrate`. `/` is home: it forwards to the
  // last project, or draws `EmptyWorkspace` — a skeleton that draws its own
  // sidebar. `/migrate` is building ANOTHER project and has its own book list;
  // the open project's sidebar there was only lost width (Will, 2026-10-07).
  // Settings has no use for a book list either; it draws its own section nav.
  const here = (): boolean =>
    path() !== "/projects" &&
    path() !== "/" &&
    path() !== "/migrate" &&
    !path().endsWith("/settings") &&
    !path().endsWith("/review");
  const showing = (): boolean => shell.sidebarShowing() && here();
  // The panel's show/hide is the top of the panel itself, and hidden, the
  // panel folds to a rail that still holds it — no border, as wide as the
  // button — rather than going.
  const rail = (): boolean => shell.project() !== undefined && here();
  // Plain values: Resizable.Panel reads its sizes once, at registration; the split owns the width after.
  const initialWidth = untrack(() => shell.sidebarWidth());
  const minWidth = SIDEBAR_WIDTH.min;
  const maxWidth = SIDEBAR_WIDTH.max;
  const screen = useScreen();
  const pageTabs = () =>
    showing() || shell.project() === undefined ? undefined : screen.versionsTab();
  return (
    <Resizable.Root
      class="h-full"
      onSizesChange={(sizes) => {
        const first = sizes[0];
        if (first !== undefined) shell.setSidebarWidth(first);
      }}
    >
      <Resizable.Panel
        initialSize={initialWidth}
        minSize={minWidth}
        maxSize={maxWidth}
        onCollapse={() => shell.setSidebarOpen(false)}
        collapseHint={{
          title: m.shell_keep_dragging_to_close_the(),
          detail: m.shell_release_to_keep_it_open(),
        }}
        // `project-panel`: put away while a proofreading card needs the room (`app.css`).
        class={cx(
          "project-panel",
          showing() ? undefined : rail() ? "shrink-0! [flex-basis:auto]!" : "hidden",
        )}
      >
        <div class={cx("flex h-full flex-col", !showing() && "bg-surface-canvas")}>
          <Show when={rail()}>
            <div
              // 36px down: Hide books' middle lines up with the editor bar's
              // (the page's 24px, then the bar's 12px) and the resource picker's.
              class={cx(
                "shrink-0 px-4 pt-9",
                showing() && "border-e border-sidebar-border bg-surface-primary",
              )}
            >
              <SidebarButton showing={showing()} />
            </div>
          </Show>
          <div class={cx("project-list", showing() ? "min-h-0 flex-1" : "hidden")}>
            <Show when={sidebarClaim()} fallback={<ProjectSidebar />} keyed>
              {(render) => render()}
            </Show>
          </div>
        </div>
      </Resizable.Panel>
      <Resizable.Handle
        edge
        label={m.shell_resize_the_project_panel()}
        class={cx("project-panel", showing() ? undefined : "hidden")}
      />
      <Resizable.Panel
        class={cx(
          "workspace-panel",
          showing() ? "relative min-w-0" : "relative min-w-0 [flex-basis:100%]!",
        )}
      >
        <WorkspacePage tabs={pageTabs()} />
      </Resizable.Panel>
    </Resizable.Root>
  );
}

function Chrome() {
  const state = useShellState();

  if (typeof document !== "undefined") onCleanup(installCommandKeys(document));

  const shell = () => readyShell(state());

  return (
    <div class="flex h-screen flex-col bg-surface-canvas">
      <Show
        when={shell()}
        fallback={<div class="h-18 shrink-0 border-b border-surface-border bg-surface-primary" />}
      >
        <AppBar />
      </Show>

      <div class="flex min-h-0 min-w-0 flex-1 flex-col">
        <div class="min-h-0 flex-1">
          <Show
            when={shell()}
            fallback={
              <div class="h-full overflow-y-auto">
                <Outlet />
              </div>
            }
          >
            <Workspace />
          </Show>
        </div>
      </div>

      <Show when={shell()}>
        {(ready) => (
          <CommandPalette
            open={ready().paletteOpen()}
            onClose={() => ready().setPaletteOpen(false)}
          />
        )}
      </Show>
      <Show when={shell()}>
        {(ready) => (
          <ImportDocumentDialog
            open={ready().importOpen()}
            onClose={() => ready().setImportOpen(false)}
          />
        )}
      </Show>
      <Show when={shell()}>
        {(ready) => (
          <Show when={ready().bookNamesOpen()}>
            <BookNamesDialog open onOpenChange={ready().setBookNamesOpen} />
          </Show>
        )}
      </Show>
      {/* Mounted only while open: each opening starts from the books as they are. */}
      <Show when={shell()}>
        {(ready) => (
          <Show when={ready().chapterLabelsOpen()}>
            <ChapterLabelsDialog open onOpenChange={ready().setChapterLabelsOpen} />
          </Show>
        )}
      </Show>
      <Show when={shell()}>
        {(ready) => (
          <Show when={ready().hiddenWarningsOpen()}>
            <HiddenWarningsDialog onOpenChange={ready().setHiddenWarningsOpen} />
          </Show>
        )}
      </Show>
      <Toaster />
    </div>
  );
}

export const Route = createFileRoute("/_app")({
  component: Chrome,
});
