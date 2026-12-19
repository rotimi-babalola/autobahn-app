import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { mapApiError, parseWithSchema, validationErrorResponse } from "@/app/api/_lib/bff";
import {
  UpstreamHttpError,
  UpstreamNetworkError,
  UpstreamParseError,
  UpstreamTimeoutError,
} from "@/lib/http";
import { RouteEngineError } from "@/modules/route-engine";
import type { ApiErrorResponse } from "@/types/trip-plan";

const BFF_MODULE_PATH = path.resolve(import.meta.dirname, "../../../src/app/api/_lib/bff.ts");

describe("server-only BFF validation and HTTP error mapping (src/app/api/_lib/bff.ts)", () => {
  it("guards the module with server-only", () => {
    const source = readFileSync(BFF_MODULE_PATH, "utf8");
    expect(source).toMatch(/^\s*import\s+["']server-only["'];/m);
  });

  it("maps zod validation failures to 400 VALIDATION_ERROR with field-level { path, message } issues", async () => {
    const schema = z.object({
      q: z.string().trim().min(1, "Query is required"),
      nested: z.object({
        lang: z.enum(["en", "de"]),
      }),
    });

    const parsed = parseWithSchema(schema, { q: "   ", nested: { lang: "fr" } });
    expect(parsed.ok).toBe(false);
    if (parsed.ok) {
      return;
    }

    expect(parsed.response.status).toBe(400);
    expect(parsed.response.headers.get("content-type")).toContain("application/json");

    const body = (await parsed.response.json()) as ApiErrorResponse;
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.message).toBeTruthy();
    expect(body.error.issues).toEqual([
      { path: "q", message: "Query is required" },
      expect.objectContaining({ path: "nested.lang" }),
    ]);

    const direct = validationErrorResponse([{ path: "body", message: "Malformed JSON body." }]);
    expect(direct.status).toBe(400);
    expect(await direct.json()).toEqual({
      error: {
        code: "VALIDATION_ERROR",
        message: "Invalid request parameters.",
        issues: [{ path: "body", message: "Malformed JSON body." }],
      },
    });
  });

  it("maps RouteEngineError('ROUTE_NOT_FOUND') to 404 ROUTE_NOT_FOUND with a sanitized static message", async () => {
    const response = mapApiError(
      new RouteEngineError("ROUTE_NOT_FOUND", "OSRM internal url https://router.internal/secret"),
    );

    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("application/json");

    const text = await response.text();
    expect(text).not.toContain("router.internal");
    expect(text).not.toContain("secret");

    const body = JSON.parse(text) as ApiErrorResponse;
    expect(body.error.code).toBe("ROUTE_NOT_FOUND");
    expect(body.error.issues).toBeUndefined();
  });

  it("maps RouteEngineError('UPSTREAM_UNAVAILABLE') and UpstreamError subclasses to 503 UPSTREAM_UNAVAILABLE without leaking URLs", async () => {
    const secretUrl = "https://upstream.internal.example/api?apikey=canary-secret-123";

    const cases: unknown[] = [
      new RouteEngineError("UPSTREAM_UNAVAILABLE", `Failed contacting ${secretUrl}`),
      new UpstreamHttpError(secretUrl, 503, "Service Unavailable"),
      new UpstreamTimeoutError(secretUrl, 8000),
      new UpstreamParseError(secretUrl),
      new UpstreamNetworkError(secretUrl, "ECONNREFUSED"),
    ];

    for (const error of cases) {
      const response = mapApiError(error);

      expect(response.status).toBe(503);
      expect(response.headers.get("content-type")).toContain("application/json");

      const text = await response.text();
      expect(text).not.toContain("upstream.internal.example");
      expect(text).not.toContain("canary-secret-123");
      expect(text).not.toContain("ECONNREFUSED");

      const body = JSON.parse(text) as ApiErrorResponse;
      expect(body.error.code).toBe("UPSTREAM_UNAVAILABLE");
      expect(body.error.issues).toBeUndefined();
    }
  });

  it("maps stray ZodErrors, unhandled GEOCODE_EMPTY, and unexpected errors to 500 INTERNAL_ERROR with a static sanitized message", async () => {
    const configZodResult = z
      .object({ OSRM_BASE_URL: z.string().url() })
      .safeParse({ OSRM_BASE_URL: "not-a-url-secret-config" });
    expect(configZodResult.success).toBe(false);

    const cases: unknown[] = [
      new Error("Boom at https://secret.internal.example/db?apikey=top-secret-xyz stack details"),
      configZodResult.success ? undefined : configZodResult.error,
      new RouteEngineError("GEOCODE_EMPTY", "Unexpected geocode empty in non-geocode handler"),
    ];

    for (const err of cases) {
      const response = mapApiError(err);

      expect(response.status).toBe(500);
      expect(response.headers.get("content-type")).toContain("application/json");

      const text = await response.text();
      expect(text).not.toContain("Boom");
      expect(text).not.toContain("secret.internal.example");
      expect(text).not.toContain("top-secret-xyz");
      expect(text).not.toContain("stack");
      expect(text).not.toContain("OSRM_BASE_URL");
      expect(text).not.toContain("not-a-url-secret-config");
      expect(text).not.toContain("Unexpected geocode empty");

      const body = JSON.parse(text) as ApiErrorResponse;
      expect(body).toEqual({
        error: {
          code: "INTERNAL_ERROR",
          message: "An unexpected internal error occurred.",
        },
      });
    }
  });
});
