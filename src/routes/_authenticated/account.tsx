import { createFileRoute, redirect } from "@tanstack/react-router";

// Keep old bookmarks and links working while consolidating account management in Settings.
export const Route = createFileRoute("/_authenticated/account")({
  beforeLoad: () => {
    throw redirect({ to: "/settings" });
  },
});
