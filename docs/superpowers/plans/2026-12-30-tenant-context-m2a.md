# Tenant context (M2a) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** every database call runs for exactly one organization, chosen by the server.

**Architecture:** `AsyncLocalStorage` holds the organization; the exported `prisma` is a Prisma client extension that applies it. Services keep their signatures.

**Spec:** `docs/superpowers/specs/2026-12-30-tenant-context-and-constraints-design.md` (its §4.2 table is the rule set).

## Global Constraints

- No schema or migration change in this PR.
- Missing context on a tenant model throws `TENANT_CONTEXT_MISSING`; never fall back silently.
- Only `Organization` is unscoped. `organizationId` from a request body or query is never used.
- The export stays typed as `PrismaClient`.

## Review Focus

1. A query built inside `runAsOrganization` and awaited outside: must still be scoped.
2. A caller's `where` or `data` naming another organization: throws, never merged.
3. A token issued before the deploy (no claim): works as the default organization.
4. An SMS job queued before the deploy: runs only while one organization exists.
5. `upsert` against another organization's row: an error, not `null`.

---

### Task 1: Context

**Files:** create `backend/src/utils/tenant-context.ts`, test beside it.

**Produces:** `runAsOrganization<T>(organizationId: string, fn: () => T | Promise<T>): Promise<T>`; `currentOrganizationId(): string`.

- [x] Tests: throws `TENANT_CONTEXT_MISSING` outside; value visible after an `await`; a lazy thenable returned by `fn` sees the value; two concurrent calls do not mix; inner call overrides outer and restores.
- [x] Watch fail, implement, pass, commit.

### Task 2: Scoping rules

**Files:** create `backend/src/utils/tenant-scope.ts`, test beside it.

**Produces:** `scopeArgs(model: string, operation: string, args: unknown, organizationId: string): unknown`.

- [x] Tests, table-driven: each operation in spec §4.2 gets the filter or scalar; `Organization` untouched; a different id in `where`, `data`, `create` or `update` throws `TENANT_MISMATCH`; a relation write in `data` throws `TENANT_NESTED_WRITE`; unknown operation throws; caller's `args` not mutated; a `Json` field holding `{ set: ... }`-like content is not taken for a relation (relation names come from the Prisma metadata).
- [x] Watch fail, implement, pass, commit.

### Task 3: Scoped client

**Files:** create `backend/src/config/scoped-client.ts` (`scopeClient(base: PrismaClient): PrismaClient`); modify `backend/src/config/database.ts` (export `prisma` scoped, `unscopedPrisma`); create `backend/vitest.integration.config.ts`, `backend/src/tenancy/isolation.itest.ts`; modify `backend/package.json` (`test:integration`), `.github/workflows/ci.yml` (run it after the migration steps).

- [x] Real-Postgres test with organizations A and B: from A, B's rows are not found, listed, counted, updated, deleted or upserted, inside and outside `$transaction`; no context rejects. Cover every model from the Prisma metadata for `findMany`, `count`, `updateMany`, `deleteMany`; the by-id operations on `Subject`, `User`, `Institute`.
- [x] Watch fail against the plain client, implement, pass, commit.

### Task 4: Requests and tokens

**Files:** create `backend/src/middleware/tenant.middleware.ts` (`createTenantMiddleware(resolve: (req) => string | Promise<string>)`); modify the app set-up (mount after the parsers, before limiters and routes), `auth.types.ts`, `auth.service.ts` (claim), `auth.middleware.ts` (mismatch); `backend/vitest.setup.ts` gives the unit suite a default organization.

- [x] Tests: claim equal passes; claim different is `403 TENANT_MISMATCH`; claim absent is the default; `req.user.organizationId` is set; a resolver error reaches the error handler.
- [x] Watch fail, implement, whole suite passes, commit.

### Task 5: Remove the hard-coded default

**Files:** the files `grep -rn DEFAULT_ORGANIZATION_ID src` lists; `eslint.config.*`.

- [x] Lint rule first (`no-restricted-imports` on the constant, the unscoped client and `new PrismaClient`), watch it fail, replace with `currentOrganizationId()`, drop `??` fallbacks, `getNow()` defaults to the context. Existing tests pass, commit.

### Task 6: Worker, jobs and scripts

**Files:** `worker.ts`, `jobs/notification.queue.ts`, `jobs/sms.job.ts`, `types/job.types.ts`, scripts with their own client.

- [x] Tests: enqueued SMS carries the organization; a job without it uses the default with one organization and fails with two; session generation runs once per active organization, one failure not stopping the others.
- [x] Watch fail, implement, pass, commit.

### Task 7: Verify and document

- [x] Unit, integration, type check, lint, build; live walk on the built stack; `check-tenant-integrity` against it; SMS job and session generation exercised live.
- [x] Docs: CLAUDE.md (tenancy bullet), doc 14 §11, doc 02, doc 16 (integration tests), tracker. Commit, review, PR.

## Changes while building

- Scripts keep their own clients: none calls a service, so they need no context until M3 makes their creates name the organization.
- `row.organizationId ?? currentOrganizationId()` stays (copy from the parent, doc 14 §3.2).
