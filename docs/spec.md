# FileStore v1 specification

FileStore is an agent-first artifact service for sharing screenshots, recordings, PDFs, and text evidence in pull requests and project work.

## Product contract

- One upload creates one immutable artifact and one stable, high-entropy public raw-file URL.
- The aggregate portal is private and owner-authenticated. It groups artifacts under one pull request, one project/task group, or Inbox.
- Named, revocable agent API keys may upload, list, edit, regroup, archive, and restore every artifact. They may list, create, and edit every group. They cannot administer keys or permanently purge objects.
- Archiving is reversible and does not break public links. Owner-confirmed purge permanently removes storage and makes the public URL return `410 Gone`.
- The owner portal browses and manages evidence but does not upload files.
- FileStore outputs links and PR-ready Markdown. It never posts to GitHub itself.

## Upload and file contract

- Clients initiate an upload through the authenticated API, upload directly to a private S3-compatible bucket through a one-hour presigned URL, and then complete the upload through the API.
- The service validates actual object size and type before publishing. The per-file maximum is 500 MB.
- Allowed evidence: PNG, JPEG, WebP, GIF, MP4, WebM, MOV, PDF, UTF-8 text, Markdown, JSON, CSV, and log files.
- HTML, SVG, scripts, executables, archives, unknown binary files, and MIME/signature mismatches are rejected.
- Public downloads are stable application URLs that redirect to short-lived presigned bucket URLs. Binary traffic does not proxy through the application.

## CLI contract

- Publish `@coreybain/filestore` with a `filestore` binary.
- Commands cover authentication, identity, upload, artifact listing/show/update/archive/restore, and group listing/create/update.
- Upload automatically detects Git and current GitHub pull-request metadata when available, with explicit PR, task group, and Inbox overrides.
- Output is available as concise human text and a stable JSON shape containing the artifact ID, public URL, Markdown, group, MIME type, byte size, and SHA-256.

## Deployment contract

- Bun/TypeScript Express API and React/Vite portal in one repository and one Railway app service.
- Separate Railway project with Postgres and a private storage bucket in Singapore/APAC.
- Production custom domain: `files.spiritdevs.com`.
- Database schema changes run as checked-in migrations before deploy; `/healthz` gates Railway deployment health.
