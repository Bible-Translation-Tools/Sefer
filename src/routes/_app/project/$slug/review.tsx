import { createFileRoute } from "@tanstack/solid-router";
import { Show, createMemo } from "solid-js";

import { m } from "#app/paraglide/messages";
import { ReviewPanel } from "#app/ui/review";
import { ShellGate } from "#app/ui/ShellGate";

export const Route = createFileRoute("/_app/project/$slug/review")({
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    readonly against?: "shared" | "writer";
    readonly pull?: number;
    readonly copy?: 1;
    readonly upload?: 1;
    /** Suggestion `before` opens after this incoming review is saved: the step before it. */
    readonly before?: number;
  } => {
    if (search.against === "writer") return { against: "writer" };
    // From the WACS panel's "Review and upload": saving this review also uploads.
    if (search.against !== "shared") return Number(search.upload) === 1 ? { upload: 1 } : {};
    if (Number(search.copy) === 1) return { against: "shared", copy: 1 };
    const pull = Number(search.pull);
    if (Number.isInteger(pull) && pull > 0) return { against: "shared", pull };
    const before = Number(search.before);
    return Number.isInteger(before) && before > 0
      ? { against: "shared", before }
      : { against: "shared" };
  },
  head: () => ({ meta: [{ title: m.page_title({ page: m.page_review() }) }] }),
  component: () => <ShellGate>{() => <ReviewForSearch />}</ShellGate>,
});

/**
 * A new review for each suggestion and each step before one: the incoming review's Done goes on
 * to the suggestion on this same route, and its sides, decisions and readings are not carried over.
 */
function ReviewForSearch() {
  const search = Route.useSearch();
  const key = createMemo(() => `review:${search().pull ?? ""}:${search().before ?? ""}`);
  return (
    <Show when={key()} keyed>
      {(_key) => <ReviewPanel />}
    </Show>
  );
}
