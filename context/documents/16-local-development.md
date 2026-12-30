# 16 — Local Development and Provider Drivers

> Until the system is hosted, the whole stack runs **offline in Docker**: Postgres, Redis, the API, the
> worker, the frontend, and local stand-ins for the paid external services. This document is the
> contract for those stand-ins ("drivers"). Production behaviour is unchanged: every driver defaults to
> the real provider.

---

## 1. Run it

```bash
cp backend/.env.local.example backend/.env        # local-only secrets; no external accounts
docker compose -f docker-compose.yml -f docker-compose.local.yml up -d --build
```

- `docker-compose.yml` is the production stack plus the dev-only `frontend` and `ngrok` services (see
  [09-cost-and-hosting.md](./09-cost-and-hosting.md) appendix). `docker-compose.local.yml` is an
  **overlay** that only adds the local services and flips the driver variables. It must never be used on
  the VPS.
- The overlay sets `NODE_ENV=development` for the backend and worker, because the backend refuses local
  drivers when `NODE_ENV=production` (§4).
- Open the app on `http://localhost` (nginx). Browsers upload straight to local storage on
  `http://localhost:9000` with presigned URLs, so use `localhost`, not a LAN IP or an ngrok URL, for
  anything that uploads files.
- The seeded super admin comes from `LMS_ADMIN_EMAIL` / `LMS_ADMIN_PASSWORD` in `backend/.env`.
- `docker-compose.dev.yml` is a separate, older standalone stack with hot reload and Postgres on host
  port 5433; it does not include the local storage service.

---

## 2. Driver matrix

A driver is selected by an environment variable, is implemented **inside the existing utility**
(`utils/r2.ts`, the SMS job, and so on) so services and their tests do not change, and defaults to the
real provider.

| Concern | Real provider (default) | Local driver | Variable | Status |
|---------|-------------------------|--------------|----------|--------|
| Database | Self-hosted Postgres 16 | Same Postgres container | — | Done |
| Redis / queues | Redis container | Same Redis container | — | Done |
| File storage | Cloudflare R2 (`STORAGE_DRIVER=r2`) | RustFS, an S3-compatible server in Docker (`STORAGE_DRIVER=local`) | `STORAGE_DRIVER` | **Done** |
| SMS | Notify.lk (`SMS_DRIVER=notify`) | Writes the message to the worker log; the `SmsLog` row becomes `SENT` (`SMS_DRIVER=log`) | `SMS_DRIVER` | **Done** |
| Clock | The system clock (`CLOCK_DRIVER=system`) | A clock you can move to any day, to test the grace days and the month boundary without waiting (`CLOCK_DRIVER=offset`) | `CLOCK_DRIVER` | **Done** |
| Video | Bunny Stream (DRM) | The backend itself: a minimal TUS upload target, a signed playback link and a plain `<video>` page; no DRM (`VIDEO_DRIVER=local`) | `VIDEO_DRIVER` | **Done** |
| Payments | PayHere | A mock checkout page on the backend that posts the same signed notify PayHere would, to the real handler (`PAYHERE_DRIVER=mock`); the PayHere sandbox with a tunnel still works | `PAYHERE_DRIVER` | **Done** |
| Live class | Zoom | Mock meeting creation only; joining a meeting needs real Zoom | `ZOOM_DRIVER` | Planned |

"Planned" rows are not implemented. Do not assume the variables exist until the row says Done. Zoom is the
only driver still planned.

### 2.1 Storage (`STORAGE_DRIVER=local`)

| Aspect | Behaviour |
|--------|-----------|
| Server | `rustfs/rustfs` (pinned tag in `docker-compose.local.yml`), S3 API on port 9000. The MinIO image used to be the usual choice, but the `minio/minio` repository is no longer published on Docker Hub (checked 2026-11-19). |
| Buckets | `lms-private` (`R2_BUCKET_NAME`) and `lms-public` (`R2_PUBLIC_BUCKET_NAME`), created by the one-shot `storage-init` service (`docker/local/storage-init.sh`, idempotent) |
| Access | Private bucket: presigned URLs only. Public bucket: anonymous `GetObject`, so avatars and banners load by URL |
| CORS | `PUT`/`GET`/`HEAD` from `http://localhost`, `:3000` and the `127.0.0.1` equivalents |
| Addressing | Path-style (`http://host:9000/<bucket>/<key>`), region `us-east-1`; R2 keeps virtual-host style and region `auto` |
| Two endpoints | `R2_ENDPOINT=http://storage:9000` is what the backend uses for HEAD/GET/DELETE inside Docker. `R2_PRESIGN_ENDPOINT=http://localhost:9000` is the host the browser calls; presigned URLs are signed for that host because a signature covers the host. Empty `R2_PRESIGN_ENDPOINT` means "same as `R2_ENDPOINT`" (this is also the production behaviour) |
| Public URLs | `R2_PUBLIC_URL=http://localhost:9000/lms-public` |
| Network | Port 9000 is bound to `127.0.0.1` only, because the credentials are committed dev values |
| Credentials | Fixed local-only values in the overlay and `backend/.env.local.example` |

Verified manually on 2026-11-19 against the real backend image in Docker (not an automated test): login, presign an avatar upload, browser-style
`PUT` with an `Origin` header, backend confirm (a `HeadObject` over the in-network endpoint), and
anonymous read of the public object all succeeded.

Course banners render with `next/image` set to `unoptimized`, so remote banner URLs (R2 or local storage) need no `images.remotePatterns` entry.

### 2.2 SMS (`SMS_DRIVER=log`)

The worker logs `SMS (log driver, not delivered)` with the recipient and rendered message and marks the
`SmsLog` row `SENT`. Settings gating, template rendering, queueing and history views all run as usual;
only the HTTP call to Notify.lk is skipped. Recipient and message validation still apply. A `SENT` row
therefore does **not** prove delivery when the log driver is active; it only exists offline.

### 2.3 Clock (`CLOCK_DRIVER=offset`)

Set the clock to a moment, then use the app as usual: `npm run dev:set-clock -- 2026-12-11T08:00:00+05:30`, or in the
compose stack `docker compose exec backend node dist/scripts/dev-set-clock.js 2026-12-11T08:00:00+05:30`
(`-- --reset` or `--reset` returns to real time). The moment needs a zone, so the same command sets the same clock on every
machine, and may be at most ten years from now. The clock keeps running from the moment you set. The script refuses to
run in production and when `CLOCK_DRIVER` is not `offset`, so it can never be set to something that does nothing.

The offset is one `OrganizationSetting` row (`dev.clockOffsetMs`) that is not in the settings registry, so the owner's
settings screen and API cannot see or change it; the API and the worker read the same row and always agree. With
`CLOCK_DRIVER=system` (the default, and the only value production accepts) the row is ignored and never read.

Every decision that depends on the date reads the clock through `getNow()` (`backend/src/services/clock.service.ts`);
time that is only recorded, or compared with time the database recorded, stays on the real clock:

| Moves with the clock | Stays on real time |
|----------------------|--------------------|
| The billing month and grace days (coverage, scan at the door, content gate, financial report, owing lists, fee reminders, bulk upload advance limit) | Audit rows, `createdAt` and other stamps the database writes |
| The day a payment was collected (`collectedAt`) and the cash day lists and counts, so a day's cash matches the day on the clock | The time a cash day was reconciled |
| The scan day, the scan time and `lastSeenAt` on a door scan; roster paid state; the owner console's today and month | Video watch attendance, Zoom join times, the SMS panel (its counts compare with the time the log was written) |
| Upcoming sessions (public timetable, a learner's upcoming classes), weekly session generation in the worker, the hand-over look-ahead | Token and presigned-link lifetimes, rate-limit windows, cooldowns (password and email change), password-reset counts, the per-number registration cap, refresh-token reuse |
| | **Exams, submissions, course module release and marker groups**: their start, lock, deadline and release checks compare with times the app records, so moving only some of them would mix two clocks. They stay on real time in this release |

Reminder caps count notifications by the time the database wrote them, so with the clock moved a reminder sent while
testing may not count towards the cap of the month on the clock. Test the day-of-month rule, not the cap, with the clock.

Set the clock **before** creating sessions or payments for the day you are testing, and create the data relative to
the clock: sessions are generated from "today" on the clock, a payment you want to count for the month on the clock has
that month as its `paymentMonth`.

### 2.4 Video (`VIDEO_DRIVER=local`)

The same contract as Bunny, served by the backend (`backend/src/utils/local-video*.ts`, selected inside `utils/bunny.ts` so
`video.service.ts` and its tests do not change):

1. **Create.** The teacher's upload form calls `POST /videos/uploads`; the row is `UPLOADING` and its provider id is a
   `local-<uuid>`.
2. **Upload.** The browser uploads with tus-js-client to `/api/dev/video-tus`, a minimal TUS 1.0.0 server (creation, `HEAD`,
   `PATCH`; resumable). Each request carries the authorization headers the API issued for that one video (an HMAC over
   `upload:<id>:<expiry>`), so no session is needed and one video's authorization cannot reach another. The bytes land in
   `LOCAL_VIDEO_DIR` (the compose stack mounts the `local-video-data` volume; on the host it defaults to a folder under the
   system temp directory), not in the S3 storage driver, because an S3 object cannot be appended to and a resumed upload
   needs an exact byte offset. The limit is 2 GiB.
3. **Finish.** Nothing becomes `READY` from the browser. Run `npm run dev:finish-video -- <local video id>` (in the compose
   stack: `docker compose exec backend node dist/scripts/dev-finish-video.js <id>`; the id is the `upload.videoId` the
   upload call returned and the `bunnyVideoId` column). The script checks every byte arrived, then posts the webhook body
   Bunny posts to `/api/videos/bunny-webhook`, signed with a local key, so the real handler verifies it and flips the row.
   `--fail` reports a failed encode. Running it again changes nothing.
4. **Play.** `GET /videos/:id/stream` runs the same enrolment and paid-month gate as production (an unpaid student gets `402`)
   and only then returns a same-origin `embedUrl`: `/api/dev/video/embed/<id>?token=…&expires=…`. The token is an HMAC bound
   to that video and an expiry (four hours, like Bunny's); it opens the playback page and the file behind it, and nothing else.
   The page is a plain `<video>` and supports range requests, so seeking works.

**Same origin only.** The upload target and the playback link are paths (`/api/dev/...`), so they work when the page and `/api`
share one origin: the compose stack (nginx) or any rewrite of `/api`. A frontend started with `npm run dev` that calls the
API on another port resolves them against the frontend and gets 404 (and cross-origin TUS would also need CORS); use the
compose stack for anything that uploads or plays a recording.

What is different from Bunny: **no DRM, no encoding, no adaptive bitrate, and a per-student watermark that is only the client
overlay.** The playback page does not speak the Player.js protocol, so the "watched 30 seconds" attendance in
`VideoPlayer` is not triggered offline (a Wave 2 task will add it when recording attendance is built). A recording row
created while the driver was `bunny` cannot be played after switching to `local` (and the reverse): the API answers
`404 LOCAL_VIDEO_UNAVAILABLE` or a Bunny error instead of a broken player.

The routes under `/api/dev` exist only when `VIDEO_DRIVER=local` and `NODE_ENV` is not production, and the process refuses to
boot in production with the driver on (§4). Through nginx the overlay mounts `docker/local/nginx-video.conf`, which lifts the
10 MB body limit for the upload route and lets the same site frame the playback page (the production `nginx.conf` only
gains an `include` that matches nothing). Files vanish with the volume (`docker compose down -v`) while the database rows
stay: recreate a video after resetting the volume.

### 2.5 Payments (`PAYHERE_DRIVER=mock`)

A stand-in for PayHere's hosted checkout (`backend/src/utils/payhere-mock.ts`, `controllers/dev-payhere.controller.ts`). It
never changes the real notify handler: it only produces the input that handler expects, signed the way PayHere signs it,
so the real signature, merchant, amount and idempotency checks run on a laptop.

1. **Initiate.** A student's "Pay this month's fee" calls `POST /payments/initiate` as usual. With the mock on, `checkoutUrl` is
   `/api/dev/payhere/pay/checkout`, the merchant is `LMS_MOCK` and the merchant secret is derived from `JWT_ACCESS_SECRET`
   (your own sandbox `PAYHERE_MERCHANT_ID`, `PAYHERE_MERCHANT_SECRET` and callback URLs win when set). No PayHere account is needed.
   The frontend goes to that page with the usual hidden form POST and never loads the PayHere SDK for it.
2. **Checkout page.** It checks the payload `hash` the way PayHere does (a changed amount, order or merchant is `400`), shows the
   order, and offers three buttons: **Succeed**, **Fail**, **Chargeback**. The page has no script, so the default CSP holds.
3. **Notify.** A button posts the notification PayHere would send (`status_code` 2, -2 or -3, form-encoded, `md5sig` signed with
   the merchant secret) to the notify URL, which defaults to the real `POST /api/payments/payhere/notify` on this API. The
   real handler decides what the payment becomes. If it refuses, the page says so (`502` with the API's reason) instead of
   returning the payer as if it had worked.
4. **Return.** Success goes to the return URL, anything else to the cancel URL; both default to the site's own `/payments` page,
   and the target is never read from the request.

For tests without a browser: `npm run dev:payhere-notify -- <payment id> succeed` (or `fail`, `chargeback`, or a raw code; in
the compose stack `docker compose exec backend node dist/scripts/dev-payhere-notify.js <payment id> succeed`). The payment id is
the order id. It reads the amount from the payment row; `--amount 1.00` or `--currency USD` send a deliberately wrong one to see
it refused. Posting a success twice leaves one `Payment` row.

What is different from PayHere: no card form, no 3-D Secure, no fees or settlement, and a notification only when you press a
button or run the script (the real PayHere also retries). Today a chargeback or failure after a success is ignored by the handler
(the payment stays `SUCCESS`) and a repeated success is accepted again; Wave 2 T5 gives both a meaning, so do not read this
mock's results as the final rules.

The pages exist only when `PAYHERE_DRIVER=mock` and `NODE_ENV` is not production, and the process refuses to boot in production with
the driver on (section 4). Same-origin only, like the video driver: use the compose stack.

---

### Database tests

`npm run test:integration` (backend) checks tenant isolation on a real Postgres and Redis. It needs `TEST_DATABASE_URL` pointing at a **migrated, throwaway** database (it writes rows, does not remove them, and deletes the notification settings) and `TEST_REDIS_URL` pointing at a throwaway Redis. CI runs it after the migrations. For example:

```bash
docker run -d --rm --name lms-it-pg -p 127.0.0.1:55439:5432 -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=it postgres:16-alpine
docker run -d --rm --name lms-it-redis -p 127.0.0.1:56379:6379 redis:7-alpine
cd backend
DATABASE_URL=postgresql://postgres@127.0.0.1:55439/it npx prisma migrate deploy
TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55439/it TEST_REDIS_URL=redis://127.0.0.1:56379 npm run test:integration
```

What it covers (`backend/src/tenancy/`): every model; every raw SQL statement; and every route the API mounts, sent as a second organization with the first one's ids, then again with the second's own ids and one foreign id at a time. A new route fails the run until it has a case in `tenancy/cases/`. A read must show its own organization something (or say why not in `blank`), and must answer the same whether or not a second organization has rows, which is what catches a leak into counts and totals. The database is emptied before each route test.

## 3. What local drivers do not give you

- **No DRM.** Bunny's MediaCage and token-authenticated playback cannot run locally. The local
  video driver (§2.4) reproduces the *contract* (create video, TUS upload, webhook to READY, signed embed URL)
  so the application flow can be exercised, with no copy protection. Never describe local playback as
  DRM-protected, and verify DRM only against a real Bunny library.
- Production requires `BUNNY_READ_ONLY_API_KEY` and `BUNNY_TOKEN_KEY` at boot; non-production does not require them at boot, but real Bunny webhook verification and playback need the respective keys.
- **No real SMS delivery, no real Zoom meetings, no real card payments.** Those need the provider's
  sandbox and, for webhooks, a public tunnel (the dev-only `ngrok` service).
- **Different performance and limits.** RustFS is not R2: no R2 edge caching, different error text, and
  different multipart behaviour. Anything that depends on those needs a real-provider check before
  launch.

---

## 4. Production guard

A local or mock driver is a deployment-time choice for development. In `backend/src/config/env.ts`, when
`NODE_ENV=production`, the process **exits at boot** if any driver is not the real provider (including `CLOCK_DRIVER=offset`), before it
checks provider credentials (`findLocalDrivers` in `backend/src/config/drivers.ts`). Tests cover the
default values, the accepted local values, the production refusal and the rejection of unknown values.

Relationship to multi-tenancy ([14-multi-tenancy-readiness.md](./14-multi-tenancy-readiness.md) §4):
drivers are **process-wide**, not per organization. `OrganizationIntegration` supplies credentials for
the *real* drivers. A local driver is never selectable per organization and never reaches production.

---

## 5. Adding a driver

1. Add the variable to `env.ts` with the real provider as the default, and extend `findLocalDrivers`.
2. Select the implementation inside the existing utility; keep exported function signatures unchanged.
3. Add unit tests for both drivers and update the production-guard test.
4. Add the service or setting to `docker-compose.local.yml` and `backend/.env.local.example`.
5. Update the matrix in §2 and the README setup notes in the same pull request.
