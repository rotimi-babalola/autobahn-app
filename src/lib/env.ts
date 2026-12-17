import "server-only";
import { z } from "zod";

export const DEFAULT_OSRM_BASE_URL = "https://router.project-osrm.org";

export interface ServerEnv {
  OSRM_BASE_URL: string;
  TANKERKOENIG_API_KEY: string | undefined;
}

export function assertServerRuntime(subject = "Server-only environment configuration"): void {
  if (typeof window !== "undefined") {
    throw new Error(`${subject} cannot be accessed in a browser runtime.`);
  }
}

assertServerRuntime();

function emptyStringToUndefined(value: unknown): unknown {
  if (typeof value !== "string") {
    return value;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

const OsrmBaseUrlSchema = z.preprocess(
  emptyStringToUndefined,
  z
    .string()
    .url("OSRM_BASE_URL must be a valid HTTP or HTTPS URL")
    .superRefine((value, ctx) => {
      const parsed = new URL(value);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "OSRM_BASE_URL must use the http:// or https:// protocol",
        });
      }
      if (parsed.search !== "" || parsed.hash !== "") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "OSRM_BASE_URL must not include query parameters or a hash fragment",
        });
      }
    })
    .transform((value) => value.replace(/\/+$/, ""))
    .default(DEFAULT_OSRM_BASE_URL),
);

const OptionalSecretSchema = z.preprocess(emptyStringToUndefined, z.string().optional());

const ServerEnvSchema = z.object({
  OSRM_BASE_URL: OsrmBaseUrlSchema,
  TANKERKOENIG_API_KEY: OptionalSecretSchema,
});

export function getServerEnv(): ServerEnv {
  assertServerRuntime();
  const parsed = ServerEnvSchema.parse({
    OSRM_BASE_URL: process.env.OSRM_BASE_URL,
    TANKERKOENIG_API_KEY: process.env.TANKERKOENIG_API_KEY,
  });

  return {
    OSRM_BASE_URL: parsed.OSRM_BASE_URL,
    TANKERKOENIG_API_KEY: parsed.TANKERKOENIG_API_KEY,
  };
}
