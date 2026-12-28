import "server-only";
import { z } from "zod";

export const DEFAULT_OSRM_BASE_URL = "https://router.project-osrm.org";
export const DEFAULT_SITE_URL = "http://localhost:3000";

export interface ServerEnv {
  OSRM_BASE_URL: string;
  TANKERKOENIG_API_KEY: string | undefined;
  SITE_URL: string;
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

function createHttpUrlSchema(envName: string, defaultUrl: string) {
  return z.preprocess(
    emptyStringToUndefined,
    z
      .string()
      .superRefine((value, ctx) => {
        let parsed: URL;
        try {
          parsed = new URL(value);
        } catch {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${envName} must be a valid HTTP or HTTPS URL`,
          });
          return;
        }
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${envName} must use the http:// or https:// protocol`,
          });
        }
        if (
          parsed.search !== "" ||
          parsed.hash !== "" ||
          value.includes("?") ||
          value.includes("#")
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${envName} must not include query parameters or a hash fragment`,
          });
        }
      })
      .transform((value) => value.replace(/\/+$/, ""))
      .default(defaultUrl),
  );
}

const OsrmBaseUrlSchema = createHttpUrlSchema("OSRM_BASE_URL", DEFAULT_OSRM_BASE_URL);
const SiteUrlSchema = createHttpUrlSchema("SITE_URL", DEFAULT_SITE_URL);

const OptionalSecretSchema = z.preprocess(emptyStringToUndefined, z.string().optional());

const ServerEnvSchema = z.object({
  OSRM_BASE_URL: OsrmBaseUrlSchema,
  TANKERKOENIG_API_KEY: OptionalSecretSchema,
  SITE_URL: SiteUrlSchema,
});

export function getServerEnv(): ServerEnv {
  assertServerRuntime();
  const parsed = ServerEnvSchema.parse({
    OSRM_BASE_URL: process.env.OSRM_BASE_URL,
    TANKERKOENIG_API_KEY: process.env.TANKERKOENIG_API_KEY,
    SITE_URL: process.env.SITE_URL,
  });

  return {
    OSRM_BASE_URL: parsed.OSRM_BASE_URL,
    TANKERKOENIG_API_KEY: parsed.TANKERKOENIG_API_KEY,
    SITE_URL: parsed.SITE_URL,
  };
}
