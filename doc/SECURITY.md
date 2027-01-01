# Security & Access Control Guide

This document summarizes the built-in security architecture, role-based access controls, department-scope boundaries, data protections, and production hardening recommendations for the **Corporate HR, Attendance & Payroll Management System**.

> **Related Docs:** [README](../README.md) · [Setup Guide](INSTALL.md) · [User Guide (EN)](USER_GUIDE_EN.md) · [ব্যবহারকারীর গাইড (BN)](USER_GUIDE_BN.md)

---

## 1. Authentication & Session Protection

| Control | Current Policy |
| :--- | :--- |
| **Session Cookie** | Signed `HttpOnly` cookie (`payroll_session`), `12-hour` lifetime (`TOKEN_TTL_MS`). Signed auth and scoped tokens strictly enforce integer `sub` and finite `exp` claims before acceptance. |
| **Secret Key Management** | Reads `SESSION_SECRET` from environment variables. If omitted, a random secret is generated and persisted in the database `meta` table; setting an explicit `SESSION_SECRET` in `.env` is strongly recommended for production so signing and 2FA encryption keys stay independent of the database file. |
| **Idle Auto-Logout** | Configurable under **Settings → Users, Roles & Security → Sessions & Logs** (`5 / 10 / 15 / 30 / 60` minutes, default `15 minutes`, or disabled), with a **60-second warning** before sign-out. |
| **Active Session Management** | Tracks live sessions (device/browser, IP, login time, last active). Admins can **Force Logout** individual sessions or **Sign Out Other** sessions immediately. |
| **Account Lockout** | `5` consecutive failed password or 2FA attempts lock the account for `15 minutes` (Admins can unlock anytime from **Users Directory**). `POST /api/auth/forgot-password/verify-2fa` returns a uniform neutral `401` even on the 5th failure that triggers lockout so valid usernames cannot be distinguished. |
| **IP Rate Limiting** | `20` failed auth attempts per IP within `15 minutes` trigger HTTP `429` throttling. Failed attempts on `POST /api/auth/login/2fa` (including invalid challenge tokens) count toward this limiter. |
| **Two-Factor Authentication (2FA)** | Optional TOTP authenticator app login (Google Authenticator, Microsoft Authenticator, Authy) with `8` one-time recovery codes (`XXXX-XXXX`), `5-minute` login challenge TTL, `10-minute` setup TTL, and replay prevention (each 6-digit code works once). |
| **Step-Up Re-Authentication** | Sensitive actions require re-entering your password (and 2FA code if enabled): `5-minute` window for standard sensitive actions (month lock, disbursement, bank advice, user/role edits, backups) and `90-second` single-use nonce for destructive operations (database restore, full reset, custom reset, demo load). |

---

## 2. Role-Based Access Control (RBAC) & Department Scope

Permissions are centrally enforced server-side across **15 modules** in 3 groups (`None`, `View`, or `Manage`):

1. **Workforce & Operations (6):** `Dashboard` *(view only)*, `Employees`, `Attendance & Roster`, `Leave Management`, `Overtime (OT)`, `Organization & Shifts`
2. **Payroll & Finance (6):** `Payroll, Banking & Salary`, `Bonus & Deductions`, `Advance & Loan EMI`, `Increments & Promotions`, `Full & Final Settlement`, `Reports & Export`
3. **System & Governance (3):** `System Settings & Policies`, `Users, Roles & Security`, `Backup & Data Reset`

### Department-Scope Isolation
Any user account may be restricted to one or more specific departments (`allowedDepartments`). To prevent cross-department changes or accidental company-wide exposure, department-scoped accounts are strictly isolated:

- **Company-Wide Rules, Selective Cleanup & Month Lock (`403`):** Blocked from updating global month configuration (`PUT /api/month-config`), deleting company-wide month data selectively (`DELETE /api/month-config/selective`), or toggling the global payroll month lock (`POST /api/month-config/toggle-lock`).
- **Global Settings & Banking (`403`):** Blocked from changing factory-wide settings, default language, payment methods, company Bank/MFS accounts, or Bank Advice signatories.
- **Shared Shift Definitions (`403`):** Blocked from creating, editing, or deleting shared company-wide shifts (`/api/shifts`).
- **Backup, Restore, Reset & Onboarding (`403`):** Blocked from all 9 backup, database download, restore, reset summary, full/custom reset, and onboarding routes.
- **Unassigned-Department Records (`403` / Hidden):** List views for recurring items, salary arrears, PF ledger entries, and leave credits only return rows with a non-empty allowed department. Scoped accounts cannot edit or delete orphaned records lacking a department assignment.
- **Audit Log Visibility:** Scoped accounts receive `none` for global audit log exports.

### Automatic Field-Level Privacy
When a role lacks permission to view personal or financial data, sensitive fields (mobile phone, NID, e-TIN, Bank/MFS account numbers, and salary amounts) are automatically redacted server-side before responses are sent.

---

## 3. Data, File Upload & Browser Safeguards

| Layer | Protection |
| :--- | :--- |
| **Database Queries** | All SQLite access (`node:sqlite`) uses parameterized prepared statements without raw string interpolation of user input. |
| **Request Origin / CSRF** | State-changing cookie-authenticated requests validate `Origin`/`Host` headers, and client API calls (including forgot-password 2FA verification and reset) consistently include `X-Requested-With: XMLHttpRequest` via `apiFetch`. |
| **HTTP Security Headers** | Sets `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and a strict `Content-Security-Policy` in production (`object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `script-src 'self'`). |
| **Error Hygiene** | Centralized `toSafeClientError` filtering (`server/httpHelpers.ts`) across API routes (including increment deletion) strips SQLite, filesystem, path, and runtime error details while preserving clean validation messages; `/api/system/custom-reset` forwards only its allowlisted validation message. |
| **Employee Document Uploads & Downloads** | Accepts only `PDF`, `JPG`, `PNG`, or `WebP` up to **5 MB**, validated by file signature (magic bytes) and stored inside confined directories (`path.resolve` + base directory boundary check). Download streaming attaches error handling and client-disconnect cleanup so missing or unreadable files cannot crash the server. |
| **Logos & Photos** | Accepts raster images only (`PNG`, `JPG`, `WebP`); SVG files are rejected to prevent embedded script payloads. |
| **Spreadsheet Export & Template Safety** | All exported Excel/CSV reports and generated ExcelJS attendance, OT, and bonus templates neutralize leading formula trigger characters so spreadsheets cannot execute unintended formulas. |
| **Atomic Updates & Month Hash Sync** | Profile updates accompanied by salary/role/department increments execute inside a single `BEGIN IMMEDIATE` transaction with revision bumping on commit. Leave-sync attendance updates automatically refresh `month_configs.dataHash` for touched unlocked months. |
| **Backups & Restores** | `.db` (up to **100 MB**) and `.json` (up to **50 MB**) backups include employee documents with path-confinement and magic-byte validation on restore. Exported `.db` snapshots strip credentials, active sessions, and secret keys followed by `VACUUM`. Restores preserve loan interest fields (`interestRatePercent`, `totalPayableAmount`), remap `salary_arrears.incrementId` across full and merge modes, and remain compatible with legacy `.db` audit-log schemas lacking `actorUsername`/`targetUsername`. |
| **Security Logs** | Tracks logins, failed attempts, lockouts, password changes, 2FA resets, role edits, and system actions (latest `500` displayed in UI, up to `5,000` retained, exportable as CSV). |

---

## 4. Production Deployment Checklist

1. Run with `NODE_ENV=production` behind **HTTPS** (Nginx + Let's Encrypt, reverse proxy, or managed cloud TLS).
2. Set a strong random `SESSION_SECRET` in `.env` (keep `.env` permissions restricted, e.g., `chmod 600 .env`).
3. Leave `ADMIN_PASSCODE` blank so every administrator signs in with an individual username, strong password, and optional 2FA.
4. Store `data/` (`payroll.db` and `employee-documents/`) on a persistent disk/volume with scheduled off-server `.db` backups.
5. Enable **2FA** on all Administrator and Accounts users and store their 8 recovery codes offline.
6. Restrict floor supervisors and department staff using **Department Scope** and least-privilege custom roles.
7. Run `npm test`, `npm run lint`, and `npm run build` after updates before restarting the production process.

---

## 5. Dependency Maintenance Note

- **`package-lock.json` & `npm audit`:** Exact dependency versions are pinned via `package-lock.json` for reproducible installs and continuous auditing (`npm audit --omit=dev`: **0 vulnerabilities**).
- **`exceljs@4.4.0` (browser-only usage):** `exceljs` is currently at the latest stable version on npm and is loaded dynamically only in browser-side import/export utilities (`src/utils/`). Its transitive dependencies are pinned to patched releases via `package.json` `overrides` (`unzipper: ^0.12.5`, `uuid: ^11.1.1`), resolving both upstream advisories. Continue monitoring upstream `exceljs` releases and remove the overrides once a newer stable version adopts them natively.
