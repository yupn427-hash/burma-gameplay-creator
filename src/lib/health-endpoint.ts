import { APP_VERSION_FALLBACK } from "./app-version";

export function createHealthResponse(
  request: Request,
  appVersion: string | undefined,
  serverEntryAvailable: boolean,
): Response {
  if (request.method !== "GET") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: {
        Allow: "GET",
        "Cache-Control": "no-store",
      },
    });
  }

  const version = typeof appVersion === "string" && appVersion.trim().length > 0
    ? appVersion.trim()
    : APP_VERSION_FALLBACK;

  if (!serverEntryAvailable) {
    return Response.json(
      {
        status: "error",
        version,
        error: "SSR application entry is unavailable.",
      },
      {
        status: 503,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  }

  return Response.json(
    { status: "ok", version },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
