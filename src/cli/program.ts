import { basename, resolve } from "node:path";
import { Command, CommanderError } from "commander";
import type {
  ArtifactSummary,
  GroupInput,
  GroupSummary,
  UploadCompleteResponse,
  UploadInitiateRequest,
  UploadInitiateResponse,
} from "../shared/contracts.ts";
import { DEFAULT_API_URL, readStoredConfig, resolveConfig, writeStoredConfig } from "./config.ts";
import { CliError } from "./errors.ts";
import { fileBody, validateUploadFile } from "./files.ts";
import { artifactMarkdown, formatArtifact, formatGroup } from "./format.ts";
import { detectGitContext, groupFromPullRequestUrl, resolveGroup } from "./git.ts";
import { ApiClient } from "./http.ts";
import type { CliDependencies } from "./types.ts";

interface JsonOption {
  json?: boolean;
}

interface UploadOptions extends JsonOption {
  pr?: string;
  group?: string;
  groupUrl?: string;
  noPr?: boolean;
  name?: string;
  description?: string;
}

export function createProgram(dependencies: CliDependencies): Command {
  const program = new Command()
    .name("filestore")
    .description("Upload and manage agent-created evidence in FileStore")
    .version("1.0.0")
    .showSuggestionAfterError()
    .exitOverride()
    .configureOutput({
      writeOut: (message) => dependencies.stdout.write(message),
      writeErr: (message) => dependencies.stderr.write(message),
    });

  const auth = program.command("auth").description("Manage FileStore agent credentials");
  auth
    .command("set")
    .description("Store an agent key securely on this machine")
    .argument("<key>", "agent API key")
    .option("--url <url>", "FileStore service URL")
    .action(async (key: string, options: { url?: string }) => {
      const stored = await readStoredConfig(dependencies);
      const apiUrl =
        options.url ?? dependencies.env.FILESTORE_API_URL ?? stored?.apiUrl ?? DEFAULT_API_URL;
      await writeStoredConfig(dependencies, { apiKey: key, apiUrl });
      dependencies.stdout.write(`Saved FileStore credentials for ${apiUrl}.\n`);
    });

  program
    .command("whoami")
    .description("Show the agent represented by the configured key")
    .option("--json", "emit stable JSON")
    .action(async (options: JsonOption) => {
      const data = await apiClient(dependencies).then((client) =>
        client.request<{ actor: { type: string; id: string; name: string } }>("/api/v1/whoami"),
      );
      if (options.json) return writeJson(dependencies, data);
      dependencies.stdout.write(`${data.actor.name} (${data.actor.type}, ${data.actor.id})\n`);
    });

  program
    .command("upload")
    .description("Upload an artifact and print its stable public URL")
    .argument("<file>", "file to upload")
    .option("--pr <url>", "attach to a GitHub pull request")
    .option("--group <name>", "attach to a task/project group")
    .option("--group-url <url>", "external URL for --group")
    .option("--no-pr", "skip automatic pull request detection and use Inbox")
    .option("--name <name>", "artifact display name")
    .option("--description <text>", "artifact description")
    .option("--json", "emit stable JSON")
    .action(async (file: string, options: UploadOptions) => {
      await uploadArtifact(file, options, dependencies);
    });

  addArtifactCommands(program, dependencies);
  addGroupCommands(program, dependencies);
  return program;
}

export async function runCli(argv: string[], dependencies: CliDependencies): Promise<void> {
  try {
    await createProgram(dependencies).parseAsync(argv, { from: "user" });
  } catch (error) {
    if (error instanceof CommanderError && error.code === "commander.helpDisplayed") return;
    throw error;
  }
}

async function uploadArtifact(
  file: string,
  options: UploadOptions,
  dependencies: CliDependencies,
): Promise<void> {
  const path = resolve(dependencies.cwd, file);
  const validated = await validateUploadFile(path);
  const [git, group, client] = await Promise.all([
    detectGitContext(dependencies.runCommand, dependencies.cwd),
    resolveGroup(options, dependencies.runCommand, dependencies.cwd),
    apiClient(dependencies),
  ]);
  const request: UploadInitiateRequest = {
    filename: basename(path),
    displayName: options.name,
    description: options.description,
    mimeType: validated.mimeType,
    sizeBytes: validated.sizeBytes,
    sha256: validated.sha256,
    group,
    git,
  };

  const initiated = await client.request<UploadInitiateResponse>("/api/v1/uploads/initiate", {
    method: "POST",
    body: JSON.stringify(request),
  });
  const uploadHeaders = new Headers(initiated.uploadHeaders);
  if (!uploadHeaders.has("Content-Type")) uploadHeaders.set("Content-Type", validated.mimeType);
  let uploadResponse: Response;
  try {
    uploadResponse = await dependencies.fetch(initiated.uploadUrl, {
      method: "PUT",
      headers: uploadHeaders,
      body: fileBody(path),
    });
  } catch (error) {
    throw new CliError(
      `Direct upload failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!uploadResponse.ok) {
    throw new CliError(
      `Direct upload failed (${uploadResponse.status} ${uploadResponse.statusText || "HTTP error"}).`,
    );
  }

  const completed = await client.request<UploadCompleteResponse>(
    `/api/v1/uploads/${encodeURIComponent(initiated.artifactId)}/complete`,
    { method: "POST", body: "{}" },
  );
  const markdown = completed.markdown || artifactMarkdown(completed.artifact);
  if (options.json) {
    return writeJson(dependencies, {
      artifactId: completed.artifact.id,
      url: completed.artifact.publicUrl,
      markdown,
      group: completed.artifact.group,
      sha256: completed.artifact.sha256,
      kind: completed.artifact.kind,
      mimeType: completed.artifact.mimeType,
      sizeBytes: completed.artifact.sizeBytes,
    });
  }
  dependencies.stdout.write(
    `Uploaded ${completed.artifact.displayName}\n${completed.artifact.publicUrl}\n\nPR Markdown:\n${markdown}\n`,
  );
}

function addArtifactCommands(program: Command, dependencies: CliDependencies): void {
  const artifacts = program.command("artifacts").description("List and manage artifacts");
  artifacts
    .command("list")
    .description("List artifacts visible to the configured agent key")
    .option("--group-id <id>", "filter by group ID")
    .option("--inbox", "show only ungrouped artifacts")
    .option("--archived", "include archived artifacts")
    .option("--search <query>", "search artifact names and descriptions")
    .option("--json", "emit stable JSON")
    .action(
      async (
        options: JsonOption & {
          groupId?: string;
          inbox?: boolean;
          archived?: boolean;
          search?: string;
        },
      ) => {
        if (options.groupId && options.inbox) {
          throw new CliError("Use only one of --group-id or --inbox.");
        }
        const query = new URLSearchParams();
        if (options.groupId) query.set("groupId", options.groupId);
        if (options.inbox) query.set("inbox", "true");
        if (options.archived) query.set("archived", "include");
        if (options.search) query.set("search", options.search);
        const client = await apiClient(dependencies);
        const items: ArtifactSummary[] = [];
        const limit = 200;
        for (let offset = 0; ; offset += limit) {
          const pageQuery = new URLSearchParams(query);
          pageQuery.set("limit", String(limit));
          pageQuery.set("offset", String(offset));
          const page = await client.request<{ items: ArtifactSummary[] }>(
            `/api/v1/artifacts?${pageQuery.toString()}`,
          );
          items.push(...page.items);
          if (page.items.length < limit) break;
        }
        if (options.json) return writeJson(dependencies, { items: items.map(artifactJson) });
        if (items.length === 0) return dependencies.stdout.write("No artifacts found.\n");
        dependencies.stdout.write(`${items.map(formatArtifact).join("\n\n")}\n`);
      },
    );

  artifacts
    .command("show")
    .description("Show one artifact")
    .argument("<id>", "artifact ID")
    .option("--json", "emit stable JSON")
    .action(async (id: string, options: JsonOption) => {
      const artifact = await requestArtifact(dependencies, id);
      if (options.json) return writeJson(dependencies, artifactJson(artifact));
      dependencies.stdout.write(
        `${formatArtifact(artifact)}\n\nPR Markdown:\n${artifactMarkdown(artifact)}\n`,
      );
    });

  artifacts
    .command("update")
    .description("Update artifact metadata or grouping")
    .argument("<id>", "artifact ID")
    .option("--name <name>", "new display name")
    .option("--description <text>", "new description")
    .option("--clear-description", "remove the description")
    .option("--group-id <id>", "move the artifact to a group")
    .option("--inbox", "move the artifact to Inbox")
    .option("--json", "emit stable JSON")
    .action(
      async (
        id: string,
        options: JsonOption & {
          name?: string;
          description?: string;
          clearDescription?: boolean;
          groupId?: string;
          inbox?: boolean;
        },
      ) => {
        if (options.description !== undefined && options.clearDescription) {
          throw new CliError("Use only one of --description or --clear-description.");
        }
        if (options.groupId && options.inbox) {
          throw new CliError("Use only one of --group-id or --inbox.");
        }
        const body: Record<string, string | null> = {};
        if (options.name !== undefined) body.displayName = options.name;
        if (options.description !== undefined) body.description = options.description;
        if (options.clearDescription) body.description = null;
        if (options.groupId !== undefined) body.groupId = options.groupId;
        if (options.inbox) body.groupId = null;
        if (Object.keys(body).length === 0) throw new CliError("No artifact changes specified.");
        const artifact = await apiClient(dependencies).then((client) =>
          client.request<ArtifactSummary>(`/api/v1/artifacts/${encodeURIComponent(id)}`, {
            method: "PATCH",
            body: JSON.stringify(body),
          }),
        );
        if (options.json) return writeJson(dependencies, artifactJson(artifact));
        dependencies.stdout.write(`${formatArtifact(artifact)}\n`);
      },
    );

  for (const action of ["archive", "restore"] as const) {
    artifacts
      .command(action)
      .description(`${action === "archive" ? "Archive" : "Restore"} an artifact`)
      .argument("<id>", "artifact ID")
      .option("--json", "emit stable JSON")
      .action(async (id: string, options: JsonOption) => {
        const artifact = await apiClient(dependencies).then((client) =>
          client.request<ArtifactSummary>(`/api/v1/artifacts/${encodeURIComponent(id)}/${action}`, {
            method: "POST",
            body: "{}",
          }),
        );
        if (options.json) return writeJson(dependencies, artifactJson(artifact));
        dependencies.stdout.write(`${formatArtifact(artifact)}\n`);
      });
  }
}

function addGroupCommands(program: Command, dependencies: CliDependencies): void {
  const groups = program.command("groups").description("List and manage artifact groups");
  groups
    .command("list")
    .description("List groups")
    .option("--json", "emit stable JSON")
    .action(async (options: JsonOption) => {
      const data = await apiClient(dependencies).then((client) =>
        client.request<{ items: GroupSummary[] }>("/api/v1/groups"),
      );
      if (options.json) return writeJson(dependencies, data);
      if (data.items.length === 0) return dependencies.stdout.write("No groups found.\n");
      dependencies.stdout.write(`${data.items.map(formatGroup).join("\n")}\n`);
    });

  groups
    .command("create")
    .description("Create a task or pull request group")
    .argument("[title]", "task group title or optional PR title override")
    .option("--url <url>", "external URL for a task group")
    .option("--pr <url>", "create a group for a GitHub pull request")
    .option("--json", "emit stable JSON")
    .action(
      async (title: string | undefined, options: JsonOption & { url?: string; pr?: string }) => {
        let body: GroupInput;
        if (options.pr) {
          body = groupFromPullRequestUrl(options.pr);
          if (title) body.title = title;
          if (options.url) throw new CliError("--url cannot be combined with --pr.");
        } else {
          if (!title) throw new CliError("Task groups require a title.");
          body = { kind: "task", title, externalUrl: options.url ?? null };
        }
        const group = await apiClient(dependencies).then((client) =>
          client.request<GroupSummary>("/api/v1/groups", {
            method: "POST",
            body: JSON.stringify(body),
          }),
        );
        if (options.json) return writeJson(dependencies, group);
        dependencies.stdout.write(`${formatGroup(group)}\n`);
      },
    );

  groups
    .command("update")
    .description("Update a group's title or external URL")
    .argument("<id>", "group ID")
    .option("--title <title>", "new title")
    .option("--url <url>", "new external URL")
    .option("--clear-url", "remove the external URL")
    .option("--json", "emit stable JSON")
    .action(
      async (
        id: string,
        options: JsonOption & { title?: string; url?: string; clearUrl?: boolean },
      ) => {
        if (options.url && options.clearUrl)
          throw new CliError("Use only one of --url or --clear-url.");
        const body: Record<string, string | null> = {};
        if (options.title !== undefined) body.title = options.title;
        if (options.url !== undefined) body.externalUrl = options.url;
        if (options.clearUrl) body.externalUrl = null;
        if (Object.keys(body).length === 0) throw new CliError("No group changes specified.");
        const group = await apiClient(dependencies).then((client) =>
          client.request<GroupSummary>(`/api/v1/groups/${encodeURIComponent(id)}`, {
            method: "PATCH",
            body: JSON.stringify(body),
          }),
        );
        if (options.json) return writeJson(dependencies, group);
        dependencies.stdout.write(`${formatGroup(group)}\n`);
      },
    );
}

async function requestArtifact(
  dependencies: CliDependencies,
  id: string,
): Promise<ArtifactSummary> {
  return apiClient(dependencies).then((client) =>
    client.request<ArtifactSummary>(`/api/v1/artifacts/${encodeURIComponent(id)}`),
  );
}

async function apiClient(dependencies: CliDependencies): Promise<ApiClient> {
  return new ApiClient(await resolveConfig(dependencies), dependencies.fetch);
}

function writeJson(dependencies: CliDependencies, value: unknown): void {
  dependencies.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function artifactJson(artifact: ArtifactSummary) {
  return {
    artifactId: artifact.id,
    url: artifact.publicUrl,
    markdown: artifactMarkdown(artifact),
    group: artifact.group,
    mimeType: artifact.mimeType,
    sizeBytes: artifact.sizeBytes,
    sha256: artifact.sha256,
    kind: artifact.kind,
    status: artifact.status,
    archivedAt: artifact.archivedAt,
  };
}
