---
name: filestore
description: Upload screenshots, screen recordings, videos, PDFs, logs, and other agent-created evidence to FileStore, then return a stable public URL and PR-ready Markdown. Use when work needs a reviewable artifact attached to a pull request, task, or project update.
---

# FileStore

Use FileStore to publish evidence created while completing work. Every upload creates a new immutable artifact; upload a revised file instead of trying to replace an existing artifact.

## Upload Flow

Always invoke the CLI as `bunx agent-filestore@latest` so the newest published package is used.

1. Confirm the file contains no secrets, credentials, private URLs, or unrelated personal information.
2. Upload from the relevant Git repository so FileStore can detect its branch, commit, and current GitHub pull request:

   ```sh
   bunx agent-filestore@latest upload <file-path>
   ```

3. Return both the stable FileStore URL and the PR-ready Markdown printed by the command.

Use structured output when another agent or script needs to consume the result:

```sh
bunx agent-filestore@latest upload <file-path> --json
```

## Grouping

Automatic pull-request detection is the default. Override it only when the artifact belongs elsewhere:

```sh
bunx agent-filestore@latest upload <file-path> --pr <github-pr-url>
bunx agent-filestore@latest upload <file-path> --group <task-name> --group-url <task-url>
bunx agent-filestore@latest upload <file-path> --no-pr
```

Use `--name` and `--description` when the filename alone will not explain the evidence.

## Authentication

FileStore requires an agent API key. Prefer an existing `FILESTORE_API_KEY` environment variable or previously stored local credentials. If neither exists, ask the user to configure the key locally; never request, print, or expose the key in conversation or committed files.

The local setup command is:

```sh
bunx agent-filestore@latest auth set <api-key>
```

Pass `--url <service-url>` only when using a FileStore instance other than the default service.

## Artifact Management

List or inspect uploads with:

```sh
bunx agent-filestore@latest artifacts list
bunx agent-filestore@latest artifacts show <artifact-id>
```

Archive an artifact when it should no longer appear in normal portal views. Archiving is reversible and must not be described as deleting the public file:

```sh
bunx agent-filestore@latest artifacts archive <artifact-id>
bunx agent-filestore@latest artifacts restore <artifact-id>
```

The agent CLI does not permanently purge artifacts. Do not work around that owner-only boundary.
