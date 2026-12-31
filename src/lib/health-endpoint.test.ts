import { describe, expect, it } from "vitest";
import { createHealthResponse } from "./health-endpoint";

describe("Worker health endpoint", () => {
  it("returns a successful JSON response with the deployed version", async () => {
    const response = createHealthResponse(
      new Request("https://worker.example/health", { method: "GET" }),
      "abc123",
      true,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({ status: "ok", version: "abc123" });
  });

  it("returns unavailable when the SSR application entry cannot load", async () => {
    const response = createHealthResponse(
      new Request("https://worker.example/health", { method: "GET" }),
      "abc123",
      false,
    );

    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      status: "error",
      version: "abc123",
      error: "SSR application entry is unavailable.",
    });
  });

  it("falls back to the bundled package version when APP_VERSION is absent", async () => {
    const response = createHealthResponse(
      new Request("https://worker.example/health", { method: "GET" }),
      undefined,
      true,
    );

    await expect(response.json()).resolves.toEqual({ status: "ok", version: "1.1.0" });
  });

  it("rejects non-GET requests and advertises GET as the allowed method", async () => {
    const response = createHealthResponse(
      new Request("https://worker.example/health", { method: "POST" }),
      "abc123",
      false,
    );

    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET");
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.text()).resolves.toBe("Method Not Allowed");
  });

  it("does not expose unrelated environment bindings", async () => {
    const response = createHealthResponse(
      new Request("https://worker.example/health", { method: "GET" }),
      "abc123",
      true,
    );
    const body = await response.text();

    expect(body).not.toContain("SUPABASE");
    expect(body).not.toContain("API_KEY");
    expect(body).not.toContain("SECRET");
  });
});
