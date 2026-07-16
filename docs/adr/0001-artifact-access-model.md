# ADR 0001: Immutable artifacts with private discovery

- Status: Accepted
- Date: 2026-07-16

## Context

Agents need durable links for PR evidence. Reviewers should not need another login, but a public index of screenshots and recordings could expose work from private repositories.

## Decision

Each upload creates one immutable `Artifact` with a high-entropy public URL. An artifact belongs to at most one pull-request or task group; no group means Inbox. The owner portal is private, while direct artifact URLs are accessible to anyone who has the link.

Named agent keys are collaborative editors and may manage all artifact and group metadata. Only the owner may create or revoke keys and permanently purge storage. Archive is reversible and preserves links. Purge is irreversible and produces a tombstone so links return `410 Gone`.

## Consequences

- PR links remain stable and auditable because bytes never change.
- Discovery and administration remain private without adding reviewer authentication.
- Revisions are separate artifacts rather than hidden overwrites.
- Key attribution identifies the uploader but does not create per-agent ownership silos.
