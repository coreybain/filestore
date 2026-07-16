import { describe, expect, test } from "bun:test";
import { detectGitContext, groupFromPullRequestUrl, resolveGroup } from "../../src/cli/git.ts";
import type { CommandRunner } from "../../src/cli/types.ts";

describe("Git and group discovery", () => {
  test("parses an explicit GitHub pull request URL", () => {
    expect(groupFromPullRequestUrl("https://github.com/coreybain/filestore/pull/42")).toEqual({
      kind: "pull_request",
      title: "coreybain/filestore#42",
      externalUrl: "https://github.com/coreybain/filestore/pull/42",
      repositoryOwner: "coreybain",
      repositoryName: "filestore",
      pullRequestNumber: 42,
    });
  });

  test("detects Git metadata and current PR through injectable commands", async () => {
    let ghJsonFields = "";
    const runner: CommandRunner = async (command, args) => {
      if (command === "git" && args.at(-1) === "HEAD" && args.includes("--abbrev-ref")) {
        return { stdout: "codex/filestore\n", stderr: "", exitCode: 0 };
      }
      if (command === "git") {
        return { stdout: "abc123\n", stderr: "", exitCode: 0 };
      }
      ghJsonFields = args.at(-1) ?? "";
      return {
        stdout: JSON.stringify({
          number: 7,
          title: "Upload evidence",
          url: "https://github.com/coreybain/filestore/pull/7",
        }),
        stderr: "",
        exitCode: 0,
      };
    };

    await expect(detectGitContext(runner, "/repo")).resolves.toEqual({
      branch: "codex/filestore",
      commitSha: "abc123",
    });
    await expect(resolveGroup({}, runner, "/repo")).resolves.toMatchObject({
      kind: "pull_request",
      title: "Upload evidence",
      repositoryOwner: "coreybain",
      repositoryName: "filestore",
      pullRequestNumber: 7,
    });
    expect(ghJsonFields).toBe("number,title,url");
  });

  test("uses Inbox without invoking gh when --no-pr is supplied", async () => {
    let calls = 0;
    const runner: CommandRunner = async () => {
      calls += 1;
      return { stdout: "", stderr: "", exitCode: 1 };
    };
    await expect(resolveGroup({ noPr: true }, runner, "/repo")).resolves.toBeNull();
    expect(calls).toBe(0);
  });

  test("rejects conflicting grouping overrides", async () => {
    const runner: CommandRunner = async () => ({ stdout: "", stderr: "", exitCode: 0 });
    await expect(resolveGroup({ group: "Task", noPr: true }, runner, "/repo")).rejects.toThrow(
      "only one",
    );
  });
});
