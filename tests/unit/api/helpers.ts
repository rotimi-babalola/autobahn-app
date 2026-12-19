import { expect } from "vitest";
import type { ApiErrorResponse } from "@/types/trip-plan";

export async function expectSanitized503(
  response: Response,
  forbiddenSubstrings: readonly string[],
): Promise<void> {
  expect(response.status).toBe(503);
  expect(response.headers.get("content-type")).toContain("application/json");

  const rawBody = await response.text();
  for (const forbidden of forbiddenSubstrings) {
    expect(rawBody).not.toContain(forbidden);
  }

  const body = JSON.parse(rawBody) as ApiErrorResponse;
  expect(body.error.code).toBe("UPSTREAM_UNAVAILABLE");
  expect(body.error.issues).toBeUndefined();
}
