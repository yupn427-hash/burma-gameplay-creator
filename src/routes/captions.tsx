import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/captions")({
  beforeLoad: () => {
    throw redirect({ to: "/ideas", search: { game: "" } });
  },
  component: () => null,
});
