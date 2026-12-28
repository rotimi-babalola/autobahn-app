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

const UNSAFE_URL_CHAR_PATTERN = /[\u0000-\u001f\u007f\s\\]/;
const EXPLICIT_HTTP_PROTOCOL_PATTERN = /^https?:\/\/[^/]/i;

function createHttpUrlSchema(envName: string, defaultUrl: string) {
  return z.preprocess(
    emptyStringToUndefined,
    z
      .string()
      .transform((value, ctx) => {
        if (UNSAFE_URL_CHAR_PATTERN.test(value)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${envName} must not contain whitespace, control characters, or backslashes`,
          });
          return z.NEVER;
        }

        let parsed: URL;
        try {
          parsed = new URL(value);
        } catch {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${envName} must be a valid HTTP or HTTPS URL`,
          });
          return z.NEVER;
        }

        if (
          (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
          !EXPLICIT_HTTP_PROTOCOL_PATTERN.test(value)
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${envName} must use the http:// or https:// protocol`,
          });
          return z.NEVER;
        }

        if (parsed.username !== "" || parsed.password !== "") {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${envName} must not include embedded credentials`,
          });
          return z.NEVER;
        }

        if (value.includes("?") || value.includes("#")) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${envName} must not include query parameters or a hash fragment`,
          });
          return z.NEVER;
        }

        return parsed.href.replace(/\/+$/, "");
      })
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
