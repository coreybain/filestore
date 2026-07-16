import path from "node:path";
import cookieParser from "cookie-parser";
import express, { type NextFunction, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { nanoid } from "nanoid";
import { z } from "zod";
import type { ApiEnvelope, GroupSummary } from "../shared/contracts.ts";
import type { Config } from "./config.ts";
import type { Actor } from "./domain.ts";
import { groupSummary } from "./domain.ts";
import { AppError, notFound } from "./errors.ts";
import type { Repository } from "./repository.ts";
import { createApiKeySecret, hashSecret, randomToken, sessionCookieName } from "./security.ts";
import type { FileStoreService } from "./service.ts";
import { storagePublicOrigin } from "./storage.ts";
import { groupInputSchema } from "./validation.ts";

interface AppDependencies {
  config: Config;
  repo: Repository;
  service: FileStoreService;
  verifyPassword?: (password: string, hash: string) => Promise<boolean>;
  webRoot?: string;
}

type AsyncHandler = (request: Request, response: Response, next: NextFunction) => Promise<void>;

const updateArtifactSchema = z
  .object({
    displayName: z.string().trim().min(1).max(255).optional(),
    description: z.string().trim().max(5000).nullable().optional(),
    groupId: z.string().min(1).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "At least one field is required");
const updateGroupSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    externalUrl: z.string().url().max(2048).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "At least one field is required");

function asyncRoute(handler: AsyncHandler) {
  return (request: Request, response: Response, next: NextFunction) =>
    void handler(request, response, next).catch(next);
}

function send<T>(response: Response, data: T, status = 200): void {
  const envelope: ApiEnvelope<T> = { ok: true, data };
  response.status(status).json(envelope);
}

function actorFrom(response: Response): Actor {
  const actor = response.locals.actor as Actor | undefined;
  if (!actor) throw new AppError(401, "unauthorized", "Authentication is required");
  return actor;
}

function routeParam(request: Request, name: string): string {
  const value = request.params[name];
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function publicKey(record: {
  id: string;
  name: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}) {
  return {
    id: record.id,
    name: record.name,
    createdAt: record.createdAt.toISOString(),
    lastUsedAt: record.lastUsedAt?.toISOString() ?? null,
    revokedAt: record.revokedAt?.toISOString() ?? null,
  };
}

export function createApp({
  config,
  repo,
  service,
  verifyPassword = Bun.password.verify,
  webRoot,
}: AppDependencies) {
  const app = express();
  const storageOrigin = storagePublicOrigin(config);
  app.disable("x-powered-by");
  app.set("trust proxy", config.TRUST_PROXY);
  app.use((_request, response, next) => {
    response.set({
      "Content-Security-Policy": `default-src 'self'; img-src 'self' ${storageOrigin} data: blob:; media-src 'self' ${storageOrigin} blob:; object-src 'self' ${storageOrigin}; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'`,
      "Cross-Origin-Opener-Policy": "same-origin",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    });
    next();
  });
  app.use(express.json({ limit: "128kb", type: ["application/json", "application/*+json"] }));
  app.use(cookieParser());

  const authenticate = asyncRoute(async (request, response, next) => {
    const sessionToken = request.cookies[sessionCookieName] as string | undefined;
    if (sessionToken) {
      const session = await repo.findSession(hashSecret(sessionToken), new Date());
      if (session) {
        response.locals.actor = { type: "owner", id: "owner", name: "Owner" } satisfies Actor;
        next();
        return;
      }
    }
    const authorization = request.header("authorization");
    if (authorization?.startsWith("Bearer ")) {
      const secret = authorization.slice(7).trim();
      const key = secret.startsWith("fs_") ? await repo.findActiveApiKey(hashSecret(secret)) : null;
      if (key) {
        response.locals.actor = { type: "agent", id: key.id, name: key.name } satisfies Actor;
        void repo.touchApiKey(key.id).catch(() => undefined);
        next();
        return;
      }
    }
    next(new AppError(401, "unauthorized", "A valid owner session or agent API key is required"));
  });

  const ownerOnly = (_request: Request, response: Response, next: NextFunction) => {
    if (actorFrom(response).type !== "owner")
      return next(new AppError(403, "owner_required", "Owner access is required"));
    next();
  };

  const requireMutationOrigin = (request: Request, response: Response, next: NextFunction) => {
    if (actorFrom(response).type === "owner") {
      const expectedOrigin = new URL(config.FILESTORE_PUBLIC_BASE_URL).origin;
      if (request.header("origin") !== expectedOrigin) {
        return next(new AppError(403, "invalid_origin", "Request origin is not allowed"));
      }
    }
    next();
  };

  const loginLimit = rateLimit({
    windowMs: 15 * 60_000,
    limit: 10,
    standardHeaders: "draft-7",
    legacyHeaders: false,
  });
  const mutationLimit = rateLimit({
    windowMs: 60_000,
    limit: 120,
    standardHeaders: "draft-7",
    legacyHeaders: false,
  });

  app.get(
    "/healthz",
    asyncRoute(async (_request, response) => {
      await repo.health();
      response.status(200).json({ ok: true });
    }),
  );

  app.post(
    "/api/v1/auth/login",
    loginLimit,
    asyncRoute(async (request, response) => {
      const parsed = z.object({ password: z.string().min(1).max(1024) }).safeParse(request.body);
      if (
        !parsed.success ||
        !(await verifyPassword(parsed.data.password, config.FILESTORE_ADMIN_PASSWORD_HASH))
      ) {
        throw new AppError(401, "invalid_credentials", "Password is incorrect");
      }
      const token = randomToken();
      const expiresAt = new Date(Date.now() + config.FILESTORE_SESSION_TTL_SECONDS * 1000);
      await repo.createSession({
        id: nanoid(),
        tokenHash: hashSecret(token),
        expiresAt,
        createdAt: new Date(),
      });
      response.cookie(sessionCookieName, token, {
        httpOnly: true,
        secure: config.FILESTORE_PUBLIC_BASE_URL.startsWith("https://"),
        sameSite: "lax",
        path: "/",
        expires: expiresAt,
      });
      send(response, { actor: { type: "owner", id: "owner", name: "Owner" } });
    }),
  );

  app.post(
    "/api/v1/auth/logout",
    authenticate,
    requireMutationOrigin,
    asyncRoute(async (request, response) => {
      const token = request.cookies[sessionCookieName] as string | undefined;
      if (token) await repo.deleteSession(hashSecret(token));
      response.clearCookie(sessionCookieName, { path: "/" });
      send(response, {});
    }),
  );

  app.get("/api/v1/whoami", authenticate, (_request, response) =>
    send(response, { actor: actorFrom(response) }),
  );

  app.post(
    "/api/v1/uploads/initiate",
    mutationLimit,
    authenticate,
    requireMutationOrigin,
    asyncRoute(async (request, response) =>
      send(response, await service.initiate(request.body, actorFrom(response)), 201),
    ),
  );
  app.post(
    "/api/v1/uploads/:id/complete",
    mutationLimit,
    authenticate,
    requireMutationOrigin,
    asyncRoute(async (request, response) =>
      send(response, await service.complete(routeParam(request, "id"), actorFrom(response))),
    ),
  );

  app.get(
    "/api/v1/artifacts",
    authenticate,
    asyncRoute(async (request, response) => {
      const query = z
        .object({
          archived: z.enum(["include", "exclude"]).default("exclude"),
          inbox: z.enum(["true", "false"]).default("false"),
          groupId: z.string().optional(),
          search: z.string().trim().max(200).optional(),
          limit: z.coerce.number().int().min(1).max(200).default(100),
          offset: z.coerce.number().int().min(0).default(0),
        })
        .parse(request.query);
      send(response, {
        items: await service.list({
          includeArchived: query.archived === "include",
          inbox: query.inbox === "true",
          groupId: query.groupId,
          search: query.search,
          limit: query.limit,
          offset: query.offset,
        }),
      });
    }),
  );
  app.get(
    "/api/v1/artifacts/:id",
    authenticate,
    asyncRoute(async (request, response) =>
      send(response, await service.get(routeParam(request, "id"))),
    ),
  );
  app.get(
    "/api/v1/artifacts/:id/preview",
    authenticate,
    asyncRoute(async (request, response) => {
      const preview = await service.textPreview(routeParam(request, "id"));
      response.set({
        "Cache-Control": "private, max-age=60",
        "Content-Type": `${preview.mimeType}; charset=utf-8`,
        "X-Content-Type-Options": "nosniff",
      });
      response.send(Buffer.from(preview.content));
    }),
  );
  app.patch(
    "/api/v1/artifacts/:id",
    mutationLimit,
    authenticate,
    requireMutationOrigin,
    asyncRoute(async (request, response) => {
      const parsed = updateArtifactSchema.safeParse(request.body);
      if (!parsed.success)
        throw new AppError(
          400,
          "invalid_request",
          "Artifact update is invalid",
          parsed.error.flatten(),
        );
      send(
        response,
        await service.update(routeParam(request, "id"), parsed.data, actorFrom(response)),
      );
    }),
  );
  app.post(
    "/api/v1/artifacts/:id/archive",
    mutationLimit,
    authenticate,
    requireMutationOrigin,
    asyncRoute(async (request, response) =>
      send(
        response,
        await service.setArchived(routeParam(request, "id"), true, actorFrom(response)),
      ),
    ),
  );
  app.post(
    "/api/v1/artifacts/:id/restore",
    mutationLimit,
    authenticate,
    requireMutationOrigin,
    asyncRoute(async (request, response) =>
      send(
        response,
        await service.setArchived(routeParam(request, "id"), false, actorFrom(response)),
      ),
    ),
  );
  app.delete(
    "/api/v1/artifacts/:id",
    mutationLimit,
    authenticate,
    requireMutationOrigin,
    ownerOnly,
    asyncRoute(async (request, response) =>
      send(response, await service.purge(routeParam(request, "id"), actorFrom(response))),
    ),
  );

  app.get(
    "/api/v1/groups",
    authenticate,
    asyncRoute(async (_request, response) =>
      send(response, { items: (await repo.listGroups()).map(groupSummary) }),
    ),
  );
  app.post(
    "/api/v1/groups",
    mutationLimit,
    authenticate,
    requireMutationOrigin,
    asyncRoute(async (request, response) => {
      const parsed = groupInputSchema.safeParse(request.body);
      if (!parsed.success)
        throw new AppError(400, "invalid_request", "Group is invalid", parsed.error.flatten());
      send<GroupSummary>(response, groupSummary(await repo.upsertGroup(parsed.data)), 201);
    }),
  );
  app.patch(
    "/api/v1/groups/:id",
    mutationLimit,
    authenticate,
    requireMutationOrigin,
    asyncRoute(async (request, response) => {
      const parsed = updateGroupSchema.safeParse(request.body);
      if (!parsed.success)
        throw new AppError(
          400,
          "invalid_request",
          "Group update is invalid",
          parsed.error.flatten(),
        );
      const group = await repo.updateGroup(routeParam(request, "id"), parsed.data);
      if (!group) throw notFound("Group");
      send(response, groupSummary(group));
    }),
  );

  app.get(
    "/api/v1/keys",
    authenticate,
    ownerOnly,
    asyncRoute(async (_request, response) =>
      send(response, { items: (await repo.listApiKeys()).map(publicKey) }),
    ),
  );
  app.post(
    "/api/v1/keys",
    mutationLimit,
    authenticate,
    requireMutationOrigin,
    ownerOnly,
    asyncRoute(async (request, response) => {
      const parsed = z.object({ name: z.string().trim().min(1).max(100) }).safeParse(request.body);
      if (!parsed.success)
        throw new AppError(
          400,
          "invalid_request",
          "API key name is invalid",
          parsed.error.flatten(),
        );
      const secret = createApiKeySecret();
      const key = await repo.createApiKey({
        id: nanoid(),
        name: parsed.data.name,
        keyHash: hashSecret(secret),
        createdAt: new Date(),
        lastUsedAt: null,
        revokedAt: null,
      });
      send(response, { key: secret, apiKey: publicKey(key) }, 201);
    }),
  );
  app.post(
    "/api/v1/keys/:id/revoke",
    mutationLimit,
    authenticate,
    requireMutationOrigin,
    ownerOnly,
    asyncRoute(async (request, response) => {
      const key = await repo.revokeApiKey(routeParam(request, "id"));
      if (!key) throw notFound("API key");
      send(response, publicKey(key));
    }),
  );

  app.get(
    "/f/:publicId/:filename",
    asyncRoute(async (request, response) => {
      const result = await service.publicUrl(routeParam(request, "publicId"));
      response.set("Cache-Control", "private, no-store");
      if (result.status === "gone") {
        response.status(410).type("text/plain").send("This artifact has been permanently removed.");
        return;
      }
      response.redirect(302, result.url);
    }),
  );

  app.use("/api", (_request, _response, next) => next(notFound("API route")));
  const staticRoot = webRoot ?? path.join(process.cwd(), "dist/web");
  app.use(express.static(staticRoot, { index: false, maxAge: "1h" }));
  app.use((request, response, next) => {
    if (request.method !== "GET" || !request.accepts("html")) return next(notFound("Route"));
    response.sendFile(path.join(staticRoot, "index.html"), (error) => {
      if (error) next(notFound("Route"));
    });
  });

  app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    if (error instanceof z.ZodError)
      error = new AppError(400, "invalid_request", "Request is invalid", error.flatten());
    const appError =
      error instanceof AppError
        ? error
        : new AppError(500, "internal_error", "An unexpected error occurred");
    if (appError.status >= 500) console.error(error);
    const envelope: ApiEnvelope<never> = {
      ok: false,
      error: {
        code: appError.code,
        message: appError.message,
        ...(appError.details === undefined ? {} : { details: appError.details }),
      },
    };
    response.status(appError.status).json(envelope);
  });

  return app;
}
