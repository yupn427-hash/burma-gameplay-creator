import { createFileRoute } from "@tanstack/react-router";
import { logWarn } from "@/lib/structured-log";

// Receives Content-Security-Policy-Report-Only violation reports so CSP can
// be tightened/enforced based on real violations instead of guessing.
export const Route = createFileRoute("/api/csp-report")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const text = (await request.text()).slice(0, 4096);
          const parsed = JSON.parse(text) as {
            "csp-report"?: Record<string, unknown>;
            body?: Record<string, unknown>;
          };
          const report = parsed["csp-report"] ?? parsed.body ?? {};
          logWarn("csp.violation", {
            directive: typeof report["violated-directive"] === "string" ? report["violated-directive"] : undefined,
            blockedUri: typeof report["blocked-uri"] === "string" ? report["blocked-uri"].slice(0, 200) : undefined,
            documentUri: typeof report["document-uri"] === "string" ? report["document-uri"].slice(0, 200) : undefined,
          });
        } catch {
          logWarn("csp.report_unparseable");
        }
        return new Response(null, { status: 204 });
      },
    },
  },
});
