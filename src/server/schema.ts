import { sql } from "drizzle-orm";
import {
  bigint,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

export const groups = pgTable(
  "groups",
  {
    id: text("id").primaryKey(),
    kind: text("kind", { enum: ["pull_request", "task"] }).notNull(),
    title: text("title").notNull(),
    externalUrl: text("external_url"),
    repositoryOwner: text("repository_owner"),
    repositoryName: text("repository_name"),
    pullRequestNumber: integer("pull_request_number"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("groups_pr_unique")
      .on(table.repositoryOwner, table.repositoryName, table.pullRequestNumber)
      .where(sql`${table.kind} = 'pull_request'`),
  ],
);

export const apiKeys = pgTable(
  "api_keys",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    keyHash: text("key_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("api_keys_name_unique").on(table.name),
    uniqueIndex("api_keys_hash_unique").on(table.keyHash),
  ],
);

export const adminSessions = pgTable(
  "admin_sessions",
  {
    id: text("id").primaryKey(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("admin_sessions_token_unique").on(table.tokenHash),
    index("admin_sessions_expiry_idx").on(table.expiresAt),
  ],
);

export const artifacts = pgTable(
  "artifacts",
  {
    id: text("id").primaryKey(),
    publicId: text("public_id").notNull(),
    storageKey: text("storage_key").notNull(),
    originalFilename: text("original_filename").notNull(),
    displayName: text("display_name").notNull(),
    description: text("description"),
    mimeType: text("mime_type").notNull(),
    kind: text("kind", { enum: ["image", "video", "pdf", "text"] }).notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    sha256: text("sha256").notNull(),
    status: text("status", { enum: ["pending", "ready", "purging", "purged", "rejected"] })
      .notNull()
      .default("pending"),
    rejectionReason: text("rejection_reason"),
    groupId: text("group_id").references(() => groups.id, { onDelete: "set null" }),
    uploadedByKeyId: text("uploaded_by_key_id").references(() => apiKeys.id, {
      onDelete: "set null",
    }),
    uploadedByKeyName: text("uploaded_by_key_name").notNull(),
    gitBranch: text("git_branch"),
    gitCommitSha: text("git_commit_sha"),
    uploadExpiresAt: timestamp("upload_expires_at", { withTimezone: true }).notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    purgedAt: timestamp("purged_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("artifacts_public_id_unique").on(table.publicId),
    uniqueIndex("artifacts_storage_key_unique").on(table.storageKey),
    index("artifacts_group_idx").on(table.groupId),
    index("artifacts_status_idx").on(table.status),
    index("artifacts_upload_expiry_idx").on(table.uploadExpiresAt),
  ],
);

export const artifactEvents = pgTable(
  "artifact_events",
  {
    id: text("id").primaryKey(),
    artifactId: text("artifact_id")
      .notNull()
      .references(() => artifacts.id, { onDelete: "cascade" }),
    eventType: text("event_type").notNull(),
    actorType: text("actor_type", { enum: ["owner", "agent", "system"] }).notNull(),
    actorId: text("actor_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("artifact_events_artifact_idx").on(table.artifactId, table.createdAt)],
);
