import type { ApiEnvelope, ArtifactSummary, GroupSummary } from "../../shared/contracts";

export interface OwnerSession {
  actor: { type: "owner"; id: string; name: string };
}

export interface AgentKeySummary {
  id: string;
  name: string;
  prefix?: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface CreatedAgentKey extends AgentKeySummary {
  key: string;
}

export interface ArtifactFilters {
  query?: string;
  groupId?: string | null;
  archived?: boolean;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: "same-origin",
    ...init,
    headers: {
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });

  const body = (await response.json().catch(() => null)) as ApiEnvelope<T> | null;
  if (!response.ok || !body?.ok || body.data === undefined) {
    throw new Error(body?.error?.message ?? `Request failed (${response.status})`);
  }
  return body.data;
}

export const api = {
  session: () => request<OwnerSession>("/api/v1/whoami"),
  login: (password: string) =>
    request<OwnerSession>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ password }),
    }),
  logout: () => request<{ loggedOut: boolean }>("/api/v1/auth/logout", { method: "POST" }),

  artifacts: async (filters: ArtifactFilters = {}) => {
    const filterParams = new URLSearchParams();
    if (filters.query) filterParams.set("search", filters.query);
    if (filters.groupId) filterParams.set("groupId", filters.groupId);
    if (filters.groupId === null) filterParams.set("inbox", "true");
    if (filters.archived !== undefined)
      filterParams.set("archived", filters.archived ? "include" : "exclude");

    const artifacts: ArtifactSummary[] = [];
    const limit = 200;
    for (let offset = 0; ; offset += limit) {
      const params = new URLSearchParams(filterParams);
      params.set("limit", String(limit));
      params.set("offset", String(offset));
      const data = await request<ArtifactSummary[] | { items: ArtifactSummary[] }>(
        `/api/v1/artifacts?${params.toString()}`,
      );
      const page = Array.isArray(data) ? data : data.items;
      artifacts.push(...page);
      if (page.length < limit) return artifacts;
    }
  },
  updateArtifact: (
    id: string,
    values: { displayName: string; description: string | null; groupId: string | null },
  ) =>
    request<ArtifactSummary>(`/api/v1/artifacts/${id}`, {
      method: "PATCH",
      body: JSON.stringify(values),
    }),
  archiveArtifact: (id: string) =>
    request<ArtifactSummary>(`/api/v1/artifacts/${id}/archive`, { method: "POST" }),
  restoreArtifact: (id: string) =>
    request<ArtifactSummary>(`/api/v1/artifacts/${id}/restore`, { method: "POST" }),
  purgeArtifact: (id: string) =>
    request<ArtifactSummary>(`/api/v1/artifacts/${id}`, { method: "DELETE" }),

  groups: async () => {
    const data = await request<GroupSummary[] | { items: GroupSummary[] }>("/api/v1/groups");
    return Array.isArray(data) ? data : data.items;
  },

  keys: async () => {
    const data = await request<AgentKeySummary[] | { items: AgentKeySummary[] }>("/api/v1/keys");
    return Array.isArray(data) ? data : data.items;
  },
  createKey: (name: string) =>
    request<{ key: string; apiKey: AgentKeySummary }>("/api/v1/keys", {
      method: "POST",
      body: JSON.stringify({ name }),
    }).then(({ key, apiKey }) => ({ ...apiKey, key })),
  revokeKey: (id: string) =>
    request<AgentKeySummary>(`/api/v1/keys/${id}/revoke`, { method: "POST" }),
};
