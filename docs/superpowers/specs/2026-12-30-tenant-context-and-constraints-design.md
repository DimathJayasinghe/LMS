# Tenant context and constraints (M2 and M3)

Date: 2026-12-30. Status: **waiting for owner approval**. Background: [14-multi-tenancy-readiness](../../../context/documents/14-multi-tenancy-readiness.md) §5, §6, §11.

## 1. Goal

Every database read and write belongs to one organization, decided by the server, and a missing decision is an error. M2 adds the context and the scoped client. M3 makes the database enforce it.

**Not goals:** host-based login (M7), per-organization provider keys (M4), Redis/R2 key prefixes and SSE channels (M5), row-level security (M8). **After M3 a second organization still cannot be onboarded**: M4 to M7 are needed first.

## 2. What we measured (Prisma 7.9.1, throwaway Postgres, 2026-12-30)

| Question | Result |
|---|---|
| Does a query hook run inside an interactive or batch transaction? | Yes |
| Does it see a nested create? | **No.** A nested child of an organization B row was written to the **default** organization, with no error |
| `findUnique` / `update` with an added `organizationId` of another organization | `null` / `P2025` |
| `upsert` aimed at another organization's row | Writes nothing (the database keeps the filter) but **returns `null` without an error** |
| Query built inside an async context, awaited outside it | The context is gone when the hook runs |

Prisma's documentation also says query extensions do not support nested reads or writes.

## 3. Approaches

| | How | For | Against |
|---|---|---|---|
| **A (recommended)** | The exported `prisma` becomes the scoped client; the organization comes from `AsyncLocalStorage`, set once per request, job and script | Services keep their signatures (65 files, about 400 calls). A new query is scoped without the author remembering | The context is implicit. Mitigated: no context means an error |
| B | Pass a scoped client or organization id into every service function | Visible at each call | Changes every signature and caller; a forgotten filter is still possible wherever someone uses the plain client |
| C | Postgres row-level security now | Enforced by the database, covers raw SQL and nested writes | Every request needs a transaction to set the variable; doc 14 defers it until measured on the one VPS |

C stays possible later on top of A.

## 4. Design

### 4.1 Context

- `tenant-context.ts`: `runAsOrganization(organizationId, fn)` and `currentOrganizationId()` (throws `TENANT_CONTEXT_MISSING`).
- A middleware after the body and cookie parsers, before rate limiters and routes, resolves the **default organization** and runs the rest of the request inside it. Host-based resolution replaces only this function in M7.
- Access tokens gain `organizationId`. `verifyToken` answers `403 TENANT_MISMATCH` when it differs from the request's. A token without it (issued before the deploy) is read as the default organization, like `tokenVersion` today; refresh issues tokens with it, so the fallback is dead after 7 days and M7 removes it. A client-supplied `organizationId` is ignored.

### 4.2 Scoped client rules (top-level operations)

| Operation | Rule |
|---|---|
| Reads, `count`, `aggregate`, `groupBy`, `updateMany`, `deleteMany`, `update`, `delete` | Add `organizationId` to `where` |
| `create`, `createMany`, `createManyAndReturn` | Set it if absent |
| `upsert` | Both of the above; a `null` result throws |
| Any operation, when the caller passed a different `organizationId` | Throw |
| Operation not in this table | Throw |
| No context, tenant model | Throw |
| `Organization` | Passes through (the only non-tenant model) |

`unscopedPrisma` exists for the tenant integrity check and platform tooling only; a lint rule restricts its import.

### 4.3 What the hook cannot see

- **Nested writes.** Correct in M2 only because one organization exists. M3 drops the column default, so every create that omits `organizationId`, nested or not, stops compiling. The compiler produces the list.
- **Nested reads** follow foreign keys from an already scoped row. Safe while a child always belongs to its parent's organization, which the integrity check verifies.
- **Foreign ids from a client** (`courseId`, `userId`, ...): the database accepts a row that points at another organization. A service must load the referenced row through the scoped client before writing it. The isolation tests try exactly this.
- **Raw SQL.** Add a bound `organizationId` filter to: `scan-code.service` (3), `user.service` (1), `card-reissue.service` (1, a `DELETE`), `hall-marks.service` (1), `payment.service` (2), `cash-report.service` (1), `row-lock` (1). Advisory locks only serialise and stay. A test fails on any new `$queryRaw`/`$executeRaw` that is neither a lock nor filtered.

### 4.4 Paths with nobody logged in

| Path | Organization |
|---|---|
| Login, registration, refresh, password reset | The request middleware (§4.1), before any lookup |
| PayHere, Zoom, Bunny webhooks | Same: default until M4 resolves it from the integration |
| SMS jobs | Payload carries `organizationId`. A job queued before the deploy lacks it: use the default only while exactly one organization exists, otherwise fail |
| Weekly session generation | Loop over active organizations, one context each |
| Scripts and seeds | `runAsOrganization(default)` explicitly |
| Health check | No tenant query |

### 4.5 M3: constraints

One migration, after M2 has been running:

1. Refuse to run if any row has a null `organizationId`.
2. Set `NOT NULL`, drop the column default.
3. Swap uniques to per-organization (doc 14 §3.3). `User.indexNumber` stays global. Run `report-scan-code-collisions` before the barcode unique (D-ACCESS-4).

The swap turns every `findUnique({ where: { email } })` into a type error, which lists the lookups to move to the composite key (login, both registrations, staff accounts, profile, owner scripts, seed; subjects; notification settings). The CI SQL verify scripts that insert rows must name the organization.

M3 is the irreversible step: take a backup first. Recovery from a refusal is the same as for `drop_permission`.

## 5. Tests

1. **Unit:** the rules of §4.2 as a pure function, every operation, with and without context.
2. **Real Postgres, two organizations** (new `*.itest.ts`, run in CI, which already has a database): for every tenant model from the Prisma metadata, organization A cannot read, count, update, delete or upsert B's rows. Mocked unit tests cannot show this, and a one-organization walk passes even with scoping broken.
3. **Routes:** an actor from A calls each route with B's ids and gets 404 or an empty list. Routes are enumerated from the routers, so a new one without a case fails.
4. **Upgrade:** scratch database, deploy with a planted null, confirm refusal, recover.
5. The existing suite, live walk, drift check and integrity check.

## 6. Delivery

Only hotfixes merge from the first PR until the last.

| PR | Content | Reversible |
|---|---|---|
| M2a | Context, scoped client, token claim, jobs and scripts, two-organization model tests | Yes |
| M2b | Raw SQL filters, route isolation tests, lint rules | Yes |
| M3 | Migration, composite keys, explicit ids on every create | **No** (backup first) |

## 7. Left to the builder

File layout, how the route test enumerates routers, and test data builders.
