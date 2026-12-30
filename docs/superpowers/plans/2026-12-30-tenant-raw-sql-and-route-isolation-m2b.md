# M2b: raw SQL filters, route isolation tests, lint rules

Spec: `../specs/2026-12-30-tenant-context-and-constraints-design.md` §4.3, §5, §6. Follows M2a (#163).

## Constraints

- The system still has exactly one organization until M3. No screen or API behaviour changes for it.
- Every filter and every route case is proven on real Postgres with data in two organizations, and seen to fail first.
- `UNION` arms are filtered one by one.

## Tasks

- [x] 1. Database tests can call services: an env setup for the integration config, Redis locally and in CI, files run one at a time.
- [x] 2. Raw SQL: `scan-code.service` (3), `user.service`, `hall-marks.service`, `card-reissue.service`, `payment.service` (2), `row-lock`. `cash-report.service` is already filtered. `assertParentOpen` refuses when the parent is not found (404), where it passed before.
- [x] 3. Guard: a test fails on raw SQL that is neither an advisory lock nor filtered (each `UNION` arm); lint rejects `$queryRawUnsafe` and `$executeRawUnsafe`.
- [x] 4. `createApp(resolveOrganization)` so a test can run the app as organization B; middleware order unchanged; importing it starts no server.
- [x] 5. Route tests: every mounted route (nested routers included) has a case or a written exemption. As B, send A's ids in path and body; send the same request as A and require success; A's rows are unchanged and the integrity checks find nothing afterwards. Also A's token, refresh cookie and login on B, and a PayHere notify for A's order on B.
- [x] 6. Run the nested module routes live; correct the tracker; docs.

## Review focus

- A foreign id in a request body accepted and written.
- A route case that passes only because its body was invalid.
- A new router mounted without a case.
