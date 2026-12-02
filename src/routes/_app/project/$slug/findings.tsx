import { createFileRoute } from "@tanstack/solid-router";

import { m } from "#app/paraglide/messages";
import { FindingsPanel } from "#app/ui/panels";
import { ShellGate } from "#app/ui/ShellGate";

export const Route = createFileRoute("/_app/project/$slug/findings")({
  head: () => ({ meta: [{ title: m.page_title({ page: m.common_findings() }) }] }),
  component: () => <ShellGate>{() => <FindingsPanel />}</ShellGate>,
});
