import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/captions")({
  validateSearch: (search: Record<string, unknown>) => ({
    game: typeof search.game === "string" ? search.game : "",
  }),
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/ideas", search: { game: search.game } });
  },
  component: () => null,
});
