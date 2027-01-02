import { createFileRoute, redirect } from "@tanstack/react-router";
import { deduplicateHashtags } from "../lib/use-task";

export const Route = createFileRoute("/captions")({
  validateSearch: (search: Record<string, unknown>) => ({
    game: typeof search.game === "string" ? search.game : "",
    caption: typeof search.caption === "string" ? deduplicateHashtags(search.caption) : "",
  }),
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/ideas", search: { game: search.game } });
  },
  component: () => null,
});
