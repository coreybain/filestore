import type { ApiEnvelope } from "../shared/contracts.ts";
import type { StoredConfig } from "./config.ts";
import { CliError } from "./errors.ts";
import type { Fetcher } from "./types.ts";

export class ApiClient {
  constructor(
    private readonly config: StoredConfig,
    private readonly fetchImplementation: Fetcher,
  ) {}

  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${this.config.apiKey}`);
    headers.set("Accept", "application/json");
    if (init.body !== undefined && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    let response: Response;
    try {
      response = await this.fetchImplementation(`${this.config.apiUrl}${path}`, {
        ...init,
        headers,
      });
    } catch (error) {
      throw new CliError(
        `Could not reach FileStore at ${this.config.apiUrl}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    const payload = await parseResponse(response);
    if (!response.ok) {
      throw new CliError(apiErrorMessage(response, payload));
    }
    if (isEnvelope<T>(payload)) {
      if (!payload.ok || payload.data === undefined) {
        throw new CliError(
          payload.error?.message ?? "FileStore returned an unsuccessful response.",
        );
      }
      return payload.data;
    }
    return payload as T;
  }
}

async function parseResponse(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function isEnvelope<T>(value: unknown): value is ApiEnvelope<T> {
  return typeof value === "object" && value !== null && "ok" in value;
}

function apiErrorMessage(response: Response, payload: unknown): string {
  if (isEnvelope<unknown>(payload) && payload.error?.message) return payload.error.message;
  if (typeof payload === "string" && payload.trim()) return payload.trim();
  return `FileStore request failed (${response.status} ${response.statusText || "HTTP error"}).`;
}
