import { createFileRoute } from "@tanstack/solid-router";

import { m } from "#app/paraglide/messages";
import { FindingsPanel } from "#app/ui/panels";
import { ShellGate } from "#app/ui/ShellGate";

/** `?code=` opens the list on one check: a proofreading popup's "Show me all examples". */
const validateSearch = (search: Record<string, unknown>): { code?: string } =>
  typeof search.code === "string" && search.code !== "" ? { code: search.code } : {};

export const Route = createFileRoute("/_app/project/$slug/findings")({
  validateSearch,
  head: () => ({ meta: [{ title: m.page_title({ page: m.common_findings() }) }] }),
  component: () => {
    const search = Route.useSearch();
    return <ShellGate>{() => <FindingsPanel code={search().code} />}</ShellGate>;
  },
});
