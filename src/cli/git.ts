import type { GroupInput } from "../shared/contracts.ts";
import { CliError } from "./errors.ts";
import type { CommandRunner } from "./types.ts";

export interface GitContext {
  branch: string | null;
  commitSha: string | null;
}

export interface GroupOptions {
  pr?: string;
  group?: string;
  groupUrl?: string;
  noPr?: boolean;
}

interface PullRequestJson {
  number?: number;
  title?: string;
  url?: string;
}

export async function detectGitContext(
  runCommand: CommandRunner,
  cwd: string,
): Promise<GitContext> {
  const [branch, commitSha] = await Promise.all([
    tryCommand(runCommand, "git", ["rev-parse", "--abbrev-ref", "HEAD"], cwd),
    tryCommand(runCommand, "git", ["rev-parse", "HEAD"], cwd),
  ]);
  return {
    branch: branch === "HEAD" ? null : branch,
    commitSha,
  };
}

export async function resolveGroup(
  options: GroupOptions,
  runCommand: CommandRunner,
  cwd: string,
): Promise<GroupInput | null> {
  validateGroupOptions(options);
  if (options.noPr) return null;
  if (options.group) {
    return { kind: "task", title: options.group, externalUrl: options.groupUrl ?? null };
  }
  if (options.pr) return groupFromPullRequestUrl(options.pr);

  const output = await tryCommand(
    runCommand,
    "gh",
    ["pr", "view", "--json", "number,title,url"],
    cwd,
  );
  if (!output) return null;
  try {
    return groupFromPullRequestJson(JSON.parse(output) as PullRequestJson);
  } catch {
    return null;
  }
}

export function groupFromPullRequestUrl(
  value: string,
): Extract<GroupInput, { kind: "pull_request" }> {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new CliError(`Invalid pull request URL: ${value}`);
  }
  const match = url.pathname.match(/^\/([^/]+)\/([^/]+)\/pull\/(\d+)\/?$/);
  if (url.hostname !== "github.com" || !match) {
    throw new CliError(
      "Pull request must be a https://github.com/<owner>/<repo>/pull/<number> URL.",
    );
  }
  const [, repositoryOwner, repositoryName, numberText] = match;
  if (!repositoryOwner || !repositoryName || !numberText) {
    throw new CliError(`Invalid pull request URL: ${value}`);
  }
  const pullRequestNumber = Number(numberText);
  const externalUrl = `https://github.com/${repositoryOwner}/${repositoryName}/pull/${pullRequestNumber}`;
  return {
    kind: "pull_request",
    title: `${repositoryOwner}/${repositoryName}#${pullRequestNumber}`,
    externalUrl,
    repositoryOwner,
    repositoryName,
    pullRequestNumber,
  };
}

function groupFromPullRequestJson(
  value: PullRequestJson,
): Extract<GroupInput, { kind: "pull_request" }> {
  if (!value.url || !value.number) throw new Error("Invalid gh response");
  const parsed = groupFromPullRequestUrl(value.url);
  parsed.title = value.title?.trim() || parsed.title;
  return parsed;
}

async function tryCommand(
  runCommand: CommandRunner,
  command: string,
  args: string[],
  cwd: string,
): Promise<string | null> {
  try {
    const result = await runCommand(command, args, { cwd });
    if (result.exitCode !== 0) return null;
    return result.stdout.trim() || null;
  } catch {
    return null;
  }
}

function validateGroupOptions(options: GroupOptions): void {
  const selected = [Boolean(options.pr), Boolean(options.group), Boolean(options.noPr)].filter(
    Boolean,
  );
  if (selected.length > 1) {
    throw new CliError("Use only one of --pr, --group, or --no-pr.");
  }
  if (options.groupUrl && !options.group) {
    throw new CliError("--group-url requires --group.");
  }
}
