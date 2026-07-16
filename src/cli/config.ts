import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CliError } from "./errors.ts";

export const DEFAULT_API_URL = "https://files.spiritdevs.com";

export interface StoredConfig {
  apiUrl: string;
  apiKey: string;
}

export interface ConfigEnvironment {
  env: Record<string, string | undefined>;
  homeDir: string;
  stateDir?: string;
}

export function getStateDir(context: ConfigEnvironment): string {
  return context.stateDir ?? context.env.FILESTORE_STATE_DIR ?? join(context.homeDir, ".filestore");
}

export async function readStoredConfig(context: ConfigEnvironment): Promise<StoredConfig | null> {
  try {
    const contents = await readFile(join(getStateDir(context), "config.json"), "utf8");
    const parsed = JSON.parse(contents) as Partial<StoredConfig>;
    if (typeof parsed.apiUrl !== "string" || typeof parsed.apiKey !== "string") {
      throw new CliError("FileStore config is invalid. Run `filestore auth set <key>` again.");
    }
    return { apiUrl: normalizeApiUrl(parsed.apiUrl), apiKey: parsed.apiKey };
  } catch (error) {
    if (error instanceof CliError) throw error;
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    if (error instanceof SyntaxError) {
      throw new CliError("FileStore config is invalid JSON. Run `filestore auth set <key>` again.");
    }
    throw error;
  }
}

export async function resolveConfig(context: ConfigEnvironment): Promise<StoredConfig> {
  const stored = await readStoredConfig(context);
  const apiKey = context.env.FILESTORE_API_KEY ?? stored?.apiKey;
  const apiUrl = context.env.FILESTORE_API_URL ?? stored?.apiUrl ?? DEFAULT_API_URL;

  if (!apiKey) {
    throw new CliError(
      "No FileStore agent key configured. Run `filestore auth set <key>` or set FILESTORE_API_KEY.",
    );
  }
  return { apiUrl: normalizeApiUrl(apiUrl), apiKey };
}

export async function writeStoredConfig(
  context: ConfigEnvironment,
  config: StoredConfig,
): Promise<void> {
  if (!config.apiKey.trim()) throw new CliError("Agent key cannot be empty.");
  const stateDir = getStateDir(context);
  const configPath = join(stateDir, "config.json");
  const temporaryPath = join(stateDir, `.config-${process.pid}-${Date.now()}.tmp`);
  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  await chmod(stateDir, 0o700);
  await writeFile(
    temporaryPath,
    `${JSON.stringify({ apiUrl: normalizeApiUrl(config.apiUrl), apiKey: config.apiKey.trim() }, null, 2)}\n`,
    { encoding: "utf8", mode: 0o600 },
  );
  await chmod(temporaryPath, 0o600);
  await rename(temporaryPath, configPath);
  await chmod(configPath, 0o600);
}

export function normalizeApiUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new CliError(`Invalid FileStore URL: ${value}`);
  }
  if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
    throw new CliError("FileStore URL must use HTTPS (HTTP is allowed only for localhost).");
  }
  if (url.username || url.password) {
    throw new CliError("FileStore URL must not contain embedded credentials.");
  }
  url.pathname = url.pathname.replace(/\/+$/, "");
  url.search = "";
  url.hash = "";
  return url.toString().replace(/\/$/, "");
}
