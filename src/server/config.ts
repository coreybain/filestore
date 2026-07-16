import { z } from "zod";

const schema = z.object({
  PORT: z.coerce.number().int().positive().default(8080),
  DATABASE_URL: z.string().min(1),
  FILESTORE_PUBLIC_BASE_URL: z.string().url().default("http://localhost:8080"),
  FILESTORE_ADMIN_PASSWORD_HASH: z.string().min(1),
  FILESTORE_SESSION_TTL_SECONDS: z.coerce.number().int().positive().default(604800),
  MAX_FILE_BYTES: z.coerce.number().int().positive().max(524_288_000).default(524_288_000),
  SIGNED_UPLOAD_TTL_SECONDS: z.coerce.number().int().positive().max(3600).default(3600),
  SIGNED_DOWNLOAD_TTL_SECONDS: z.coerce.number().int().positive().max(3600).default(900),
  AWS_ENDPOINT_URL: z.string().url(),
  AWS_ACCESS_KEY_ID: z.string().min(1),
  AWS_SECRET_ACCESS_KEY: z.string().min(1),
  AWS_S3_BUCKET_NAME: z.string().min(1),
  AWS_DEFAULT_REGION: z.string().min(1).default("auto"),
  AWS_S3_URL_STYLE: z
    .enum(["path", "virtual", "path-style", "virtual-host"])
    .default("path")
    .transform((value) => (value.startsWith("path") ? "path" : "virtual")),
  TRUST_PROXY: z.coerce.number().int().min(0).default(1),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  return schema.parse(env);
}
