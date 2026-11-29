import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/growth")({
  beforeLoad: () => {
    throw redirect({ to: "/tiktok-analyzer" });
  },
});
