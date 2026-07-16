CREATE TABLE "groups" (
  "id" text PRIMARY KEY NOT NULL,
  "kind" text NOT NULL,
  "title" text NOT NULL,
  "external_url" text,
  "repository_owner" text,
  "repository_name" text,
  "pull_request_number" integer,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX "groups_pr_unique" ON "groups" ("repository_owner", "repository_name", "pull_request_number") WHERE "kind" = 'pull_request';

CREATE TABLE "api_keys" (
  "id" text PRIMARY KEY NOT NULL,
  "name" text NOT NULL,
  "key_hash" text NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "last_used_at" timestamptz,
  "revoked_at" timestamptz
);
CREATE UNIQUE INDEX "api_keys_name_unique" ON "api_keys" ("name");
CREATE UNIQUE INDEX "api_keys_hash_unique" ON "api_keys" ("key_hash");

CREATE TABLE "admin_sessions" (
  "id" text PRIMARY KEY NOT NULL,
  "token_hash" text NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX "admin_sessions_token_unique" ON "admin_sessions" ("token_hash");
CREATE INDEX "admin_sessions_expiry_idx" ON "admin_sessions" ("expires_at");

CREATE TABLE "artifacts" (
  "id" text PRIMARY KEY NOT NULL,
  "public_id" text NOT NULL,
  "storage_key" text NOT NULL,
  "original_filename" text NOT NULL,
  "display_name" text NOT NULL,
  "description" text,
  "mime_type" text NOT NULL,
  "kind" text NOT NULL,
  "size_bytes" bigint NOT NULL,
  "sha256" text NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "rejection_reason" text,
  "group_id" text REFERENCES "groups"("id") ON DELETE SET NULL,
  "uploaded_by_key_id" text REFERENCES "api_keys"("id") ON DELETE SET NULL,
  "uploaded_by_key_name" text NOT NULL,
  "git_branch" text,
  "git_commit_sha" text,
  "upload_expires_at" timestamptz NOT NULL,
  "completed_at" timestamptz,
  "archived_at" timestamptz,
  "purged_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX "artifacts_public_id_unique" ON "artifacts" ("public_id");
CREATE UNIQUE INDEX "artifacts_storage_key_unique" ON "artifacts" ("storage_key");
CREATE INDEX "artifacts_group_idx" ON "artifacts" ("group_id");
CREATE INDEX "artifacts_status_idx" ON "artifacts" ("status");
CREATE INDEX "artifacts_upload_expiry_idx" ON "artifacts" ("upload_expires_at");

CREATE TABLE "artifact_events" (
  "id" text PRIMARY KEY NOT NULL,
  "artifact_id" text NOT NULL REFERENCES "artifacts"("id") ON DELETE CASCADE,
  "event_type" text NOT NULL,
  "actor_type" text NOT NULL,
  "actor_id" text,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX "artifact_events_artifact_idx" ON "artifact_events" ("artifact_id", "created_at");
