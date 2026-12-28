import "server-only";
import { z } from "zod";
import {
  createHttpUrlSchema,
  DEFAULT_SITE_URL,
  emptyStringToUndefined,
  SiteUrlSchema,
} from "@/lib/site-url";

export const DEFAULT_OSRM_BASE_URL = "https://router.project-osrm.org";
export { DEFAULT_SITE_URL };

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

const OsrmBaseUrlSchema = createHttpUrlSchema("OSRM_BASE_URL", DEFAULT_OSRM_BASE_URL);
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
