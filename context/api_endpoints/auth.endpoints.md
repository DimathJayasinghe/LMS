# Auth API Endpoints

This document describes the currently available authentication endpoints in the backend.

> **Planned change (not implemented, 2026-11-19):** once organizations exist, `email` is unique per organization, so login and registration resolve the organization from the request host first (falling back to the default organization), and the access token carries `orgId`. See `documents/14-multi-tenancy-readiness.md` §5. Today `email` is globally unique.

## Base URL

```
http://localhost:5000/api/auth
```

## Cookies

The auth system uses HTTP-only cookies.

| Cookie | Purpose | Path | Notes |
| --- | --- | --- | --- |
| `access_token` | Access token | `/` | Used by protected routes. The cookie lives as long as the refresh cookie (7 days); the JWT inside expires after `JWT_ACCESS_EXPIRES_IN` (15 minutes) and the backend answers an expired one with `data.expired = true`. |
| `refresh_token` | Refresh token | `/api/auth` | Used only by `/refresh`. |

## Response Shapes (Current Implementation)

Current error shapes in use today:

### Success (controllers)

```json
{
	"status": "success",
	"data": {},
	"message": "..."
}
```

### Validation error (middleware)

```json
{
	"status": "error",
	"message": "Validation failed",
	"data": [
		{ "field": "email", "message": "Invalid email address" }
	]
}
```

### Service error (AppError)

```json
{
	"status": "error",
	"message": "Invalid email or password.",
	"code": "INVALID_CREDENTIALS"
}
```

### Auth middleware error (verifyToken)

```json
{
	"status": "error",
	"message": "Token expired. Please refresh.",
	"data": { "expired": true }
}
```

Beyond an expired token, `verifyToken` reads the account row on every request (primary key lookup): the role comes from the database, and the token must carry the account's current `tokenVersion`. A deactivated account, a role change, a password change or a staff reset therefore applies on the very next request:

```json
{
	"status": "error",
	"code": "SESSION_REVOKED",
	"message": "Your session has ended. Please log in again.",
	"data": { "expired": false }
}
```

`403 PASSWORD_CHANGE_REQUIRED` is returned for every route except `GET /api/auth/me`, `POST /api/auth/logout`, `POST /api/auth/refresh` and `PATCH /api/users/me/password` while the account has `mustChangePassword` set (after a staff reset).

## User Object Shape

Returned in `register`, `login`, `refresh`, and `me`:

```json
{
	"id": "uuid",
	"indexNumber": 1,
	"email": "user@example.com",
	"name": "User Name",
	"role": "STUDENT",
	"phone": "0771234567",
	"nic": "200012345678",
	"createdAt": "2026-05-10T09:32:03.340Z",
	"mustChangePassword": false
}
```

`mustChangePassword` is `true` after a staff-assisted reset; the client must send the user to the change-password screen (`/auth/change-password`).

> **`GET /me` additionally returns** the caller's own `barcode` (the global LMS entrance QR value, may be
> `null`), `setupCompleted` (boolean) and `homeInstituteId` (the branch a desk account starts on, or `null`).
> These are `me`-only — `register`/`login`/`refresh` omit them.

## Endpoints Summary

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| POST | `/register` | None | Register a new student account. |
| POST | `/login` | None | Login and set auth cookies. |
| POST | `/refresh` | Refresh cookie | Rotate tokens and reset cookies. |
| POST | `/logout` | None | Clear auth cookies (best-effort). |
| GET | `/me` | Access cookie | Return current user profile. |

## Endpoint Details

### POST `/register`

Creates a new student account and sets auth cookies. Public sign-up always creates a `STUDENT` of the default organization; there is no field to choose a role or an organization.

**Request body**

```json
{
	"email": "user@example.com",
	"name": "User Name",
	"password": "Password1",
	"dateOfBirth": "2008-04-12",
	"phone": "077 123 4567",
	"guardianName": "Nimal Silva",
	"guardianMobile": "071 234 5678",
	"guardianConsent": true,
	"address": "12 Temple Road",
	"city": "Kandy"
}
```

**Validation rules** (the body is strict: an unknown key, including `nic`, is a 400)

- `email`: valid email, max 255 chars, lowercased
- `name`: 2-100 chars
- `password`: 8-72 chars, must include upper, lower, number
- `dateOfBirth`: required, `YYYY-MM-DD`, a real date, not in the future on the organization's day (`INVALID_DATE_OF_BIRTH`)
- `phone`, `guardianMobile`: Sri Lankan **mobile** numbers (`0712345678`, `+94 71 234 5678`, `94712345678` and spaced forms are accepted; landlines are not) and are stored as `+947XXXXXXXX`. At least one of the two is required, so somebody is reachable
- `guardianName`: 2-100 chars; `address` max 500, `city` max 100 (all optional)
- A student younger than `identity.minorAgeYears` (default 18) on the organization's day needs `guardianName` and `guardianMobile` (`GUARDIAN_REQUIRED`) and `guardianConsent: true` (`GUARDIAN_CONSENT_REQUIRED`); the moment of consent is stored (`guardianConsentAt`)
- No NIC number is collected at sign-up. A student registered with a mobile (their own or a guardian's) and, for a minor, a guardian with consent, is complete from the start (`setupCompleted: true`); NIC photos are no longer collected (see `account-setup.endpoints.md`)

**Success (201)**

```json
{
	"status": "success",
	"data": { "id": "uuid", "indexNumber": "…", "name": "User Name", "email": "user@example.com", "role": "STUDENT", "barcode": "LMS-…", "mustChangePassword": false, "setupCompleted": false },
	"message": "Registration successful."
}
```

The answer carries only those fields: no phone, date of birth, guardian or address.

**Errors**

- 400 validation error (see validation error shape), `GUARDIAN_REQUIRED`, `GUARDIAN_CONSENT_REQUIRED`, `INVALID_DATE_OF_BIRTH`
- 403 `SELF_REGISTRATION_DISABLED`: the owner turned `identity.register.selfRegistrationEnabled` off; the front desk can still register walk-ins (`POST /users/students`)
- 409 `EMAIL_ALREADY_EXISTS` (service error shape)
- 409 `CODE_UNAVAILABLE`: registration could not allocate its generated card; retry registration.
- 429 `REGISTRATION_LIMIT_REACHED`: `identity.register.perPhonePerDay` (default 5) students already registered in the last 24 hours with this mobile number, as the student's or as a guardian's. Siblings legitimately share a number, so the cap is generous; the message sends the person to the front desk, which is not capped. The code does not say whose number it is.
- 429 `Too many requests. Please try again later.` (limiter body, no code): more than `identity.register.perIpPerHour` (default 60) registrations from one address in an hour (one-hour window)

### POST `/login`

Authenticates and sets auth cookies.

**Request body**

```json
{
	"email": "user@example.com",
	"password": "Password1"
}
```

**Success (200)**

```json
{
	"status": "success",
	"data": { "...user" },
	"message": "Login successful."
}
```

**Errors**

- 400 validation error
- 401 `INVALID_CREDENTIALS` (service error shape)
- 403 `ACCOUNT_DEACTIVATED` (service error shape)

### POST `/refresh`

Rotates refresh token and issues a new access token. Requires `refresh_token` cookie.

The presented token is marked rotated (`RefreshToken.rotatedAt`), not deleted. If the same token is presented again within `REFRESH_REUSE_GRACE_SECONDS` (default 10; `0` disables) it is treated as a duplicate from another tab or a retried request and a fresh pair is issued without revoking anything. Presented after that window, or when the hash is unknown for a current-version token, it is reuse: every refresh token of the user is revoked and `REFRESH_TOKEN_REUSED` is returned. A token issued before the last revocation (role change, deactivation, password change or reset: `tokenVersion` moved on) answers a plain `401 INVALID_REFRESH_TOKEN` and revokes nothing, so a stale device cannot end the user's newer sessions. Tokens carry the `tokenVersion` read with the credential at login or refresh, so a login or refresh that races a reset produces tokens that are dead on arrival. Refresh is exempt from the global limiter and has its own per-user limit, with an address fallback for invalid or missing tokens.

**Request body**

None

**Success (200)**

```json
{
	"status": "success",
	"data": { "...user" },
	"message": "Token refreshed successfully."
}
```

**Errors**

- 401 missing refresh cookie
	```json
	{ "status": "error", "message": "No refresh token provided. Please log in." }
	```
- 401 `INVALID_REFRESH_TOKEN` (service error shape)
- 401 `REFRESH_TOKEN_REUSED` (service error shape)
- 403 `ACCOUNT_DEACTIVATED` (service error shape)

### POST `/logout`

Clears cookies and deletes the stored refresh token (best-effort). Always returns 200.

**Request body**

None

**Success (200)**

```json
{
	"status": "success",
	"message": "Logged out successfully."
}
```

### GET `/me`

Returns the authenticated user's profile. Requires `access_token` cookie.

**Success (200)**

```json
{
	"status": "success",
	"data": { "...user" }
}
```

**Errors**

- 401 missing or invalid access cookie (auth middleware shape)
- 404 `USER_NOT_FOUND` (service error shape)

### Request limits

Defaults per minute: global 100 per anonymous address or 200 per authenticated user; login 10 per normalized email and address plus 60 per address; registration 30 per address; refresh 20 per verified user or anonymous address. Operators can adjust these values with the `RATE_LIMIT_*` environment variables.

`GET /auth/me` additionally returns `organization: { id, name, timezone }` for the caller (or null where the organization relation is absent).
