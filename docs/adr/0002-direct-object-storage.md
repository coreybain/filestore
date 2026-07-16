# ADR 0002: Direct private-bucket transfers behind stable links

- Status: Accepted
- Date: 2026-07-16

## Context

Screen recordings can be hundreds of megabytes. Sending them through the application would consume memory, CPU, and service egress and would make deploy/runtime limits part of the upload path.

## Decision

FileStore stores bytes in a private Railway S3-compatible bucket. Authenticated clients receive a short-lived presigned PUT URL, upload directly, and call a completion endpoint. Completion checks object metadata and a bounded signature sample before making the artifact ready.

Public artifact routes are stable application URLs. They authorize by possession of the high-entropy public ID and redirect to a fresh short-lived presigned GET URL. The service never exposes bucket credentials or permanent object URLs.

Postgres stores metadata, groups, keys, sessions, and audit events. Checked-in Drizzle migrations run before each deploy. A single advisory-locked maintenance loop rejects stale upload intents and removes orphaned objects.

## Consequences

- Large-file traffic bypasses the app service.
- Bucket credentials stay server-side and can be rotated independently.
- Public links stay stable while every underlying grant expires quickly.
- The application must explicitly clean stale uploads because Railway buckets do not supply lifecycle rules.
