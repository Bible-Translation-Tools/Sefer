import { createFileRoute, lazyRouteComponent, notFound } from "@tanstack/solid-router";

const loadClipsPage = async () => {
  if (__SEFER_DESIGN__) {
    const page = await import("#dev/ClipsPage");
    return { default: page.ClipsPage };
  }
  throw notFound();
};

export const Route = createFileRoute("/tutorial")({
  beforeLoad: () => {
    if (!__SEFER_DESIGN__) throw notFound();
  },
  validateSearch: (search: Record<string, unknown>): { clip?: string } =>
    typeof search.clip === "string" ? { clip: search.clip } : {},
  head: () => ({ meta: [{ title: "Sefer — tutorial" }] }),
  component: lazyRouteComponent(loadClipsPage),
});
