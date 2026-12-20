# Installation & Deployment Guide

This guide covers every supported method for installing, configuring, and running the **Corporate HR, Attendance & Payroll Management System** in local development and production environments.

> **Persistence Requirement:** Application state is stored on disk in an embedded SQLite database (`data/payroll.db` by default). Always deploy on a host with persistent filesystem storage. Stateless/serverless hosts (such as Vercel or Netlify) are not supported.

---

## Table of Contents

- [1. Prerequisites](#1-prerequisites)
- [2. Environment Configuration (.env)](#2-environment-configuration-env)
- [3. Local Development](#3-local-development)
- [4. Production Deployment Matrix](#4-production-deployment-matrix)
  - [4.1 Docker & Docker Compose (Recommended)](#41-docker--docker-compose-recommended)
  - [4.2 Linux VPS with PM2 & Nginx (Custom Domain + TLS)](#42-linux-vps-with-pm2--nginx-custom-domain--tls)
  - [4.3 On-Premise / Office LAN (Direct Node.js)](#43-on-premise--office-lan-direct-nodejs)
  - [4.4 Managed PaaS (Railway, Render, Fly.io)](#44-managed-paas-railway-render-flyio)
- [5. Automated Database Backups (WAL-Safe)](#5-automated-database-backups-wal-safe)
- [6. Verification & Troubleshooting](#6-verification--troubleshooting)

---

## 1. Prerequisites

- **Node.js `>= 22.5.0`** *(required for the built-in `node:sqlite` module)*
- **npm `>= 9.0.0`**
- **Git** *(to clone the repository and pull updates)*

Verify your local toolchain:

```bash
node -v   # Must be v22.5.0 or higher
npm -v
```

---

## 2. Environment Configuration (.env)

Copy `.env.example` to `.env` in the project root:

```bash
# Linux / macOS / Git Bash
cp .env.example .env

# Windows CMD
copy .env.example .env
```

`server.ts` loads `.env` automatically on startup via `dotenv/config`.

### Environment Variables Reference

| Variable | Description | Production Default / Recommendation |
| :--- | :--- | :--- |
| `PORT` | HTTP server listening port | `3000` |
| `NODE_ENV` | Runtime mode (`development` or `production`) | `production` |
| `SESSION_SECRET` | HMAC-SHA256 signing key for session tokens | 64-character random hex string *(required in production)* |
| `PAYROLL_DB_PATH` | SQLite database file path | `data/payroll.db` (`/app/data/payroll.db` in Docker) |
| `ADMIN_PASSCODE` | Optional server-side passcode override for `admin` | Leave empty to claim the initial Admin account via UI |
| `APP_URL` | Public base URL of your deployment (optional) | e.g., `https://payroll.yourcompany.com` |

<a id="generate-session-secret"></a>
### Generate a `SESSION_SECRET` (Required for Production)

Always configure a persistent `SESSION_SECRET` in production so signed user sessions remain valid across server restarts:

```bash
# Cross-platform (Windows, macOS, Linux) via Node.js
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# Linux / macOS / Git Bash via OpenSSL
openssl rand -hex 32
```

Paste the generated 64-character hex string into `.env` without quotes:

```env
NODE_ENV=production
PORT=3000
SESSION_SECRET=your_64_character_hex_secret
```

---

## 3. Local Development

1. **Clone & Install Dependencies:**
   ```bash
   git clone https://github.com/tufaful/PayrollMS.git
   cd PayrollMS
   npm install
   ```

2. **Start the Development Server:**
   ```bash
   npm run dev
   ```
   Starts the Express API server with integrated Vite middleware at **`http://localhost:3000`** and automatically initializes `data/payroll.db`.

3. **Initial Admin Provisioning:**
   Open `http://localhost:3000` in your browser. On a fresh database with no users (`ADMIN_PASSCODE` empty), complete the **Create Initial Admin Account** form (alphanumeric password, 8+ characters) to sign in with full admin privileges.

4. **Recommended Initial Configuration Sequence:**
   - **Settings:** Configure organization profile, currency, weekly holidays, OT rules, shifts, departments, designations, and salary grades.
   - **Employees:** Register workforce records and assign departments, shifts, salary grades, and biometric punch IDs.
   - **Attendance:** Record daily attendance, manage shift rosters, or test biometric imports using `samples/1_attlog.dat`.
   - **Overtime & Bonus:** Apply extra OT hours, night allowances, bonuses, and deductions.
   - **Salary Sheet & Payslips:** Compute monthly payroll, lock finalized months, and print payslips.
   - **Reports & RBAC:** Export Excel/CSV/PDF reports and provision scoped `hr`, `accounts`, or custom user accounts under **Users & Roles**.

5. **Verify Type-Checking & Production Bundle Locally:**
   ```bash
   npm run lint
   npm run build
   NODE_ENV=production npm start
   ```

---

## 4. Production Deployment Matrix

In production (`NODE_ENV=production`), Express serves the pre-built React frontend from `dist/`, all `/api/*` endpoints, and SQLite persistence from a single Node.js `v22.5+` process listening on `0.0.0.0:3000`.

| Method | Target Environment | Persistence Layer | Domain & TLS |
| :--- | :--- | :--- | :--- |
| **4.1 Docker & Docker Compose** *(Recommended)* | Linux servers & cloud VMs | `payroll_data` Docker volume (`/app/data`) | Optional reverse proxy |
| **4.2 Linux VPS (PM2 + Nginx)** | Ubuntu / Debian VPS or bare-metal server | Local filesystem (`data/payroll.db`) | Custom domain + Let's Encrypt TLS |
| **4.3 On-Premise / Office LAN** | Dedicated office machine (Windows / macOS / Linux) | Local project directory (`data/payroll.db`) | Internal LAN IP (`http://<host-ip>:3000`) |
| **4.4 Managed PaaS** | Railway, Render, Fly.io | Mounted persistent disk (`/app/data`) | Platform-managed HTTPS |

---

### 4.1 Docker & Docker Compose (Recommended)

The repository includes a production `Dockerfile` (Node 22 slim, automated `npm run build`, `/app/data` storage, and `/api/health` healthcheck) and `docker-compose.yml` (configured to forward `PORT`, `SESSION_SECRET`, `ADMIN_PASSCODE`, and `APP_URL` from `.env` automatically).

1. **Install Docker & Compose Plugin (Ubuntu / Debian):**
   ```bash
   sudo apt update && sudo apt install -y docker.io docker-compose-v2 git
   sudo systemctl enable --now docker
   sudo usermod -aG docker $USER
   ```
   *(Log out and log back in for Docker group membership to take effect.)*

2. **Clone Repository & Create `.env`:**
   ```bash
   git clone https://github.com/tufaful/PayrollMS.git
   cd PayrollMS
   cp .env.example .env
   ```
   Edit `.env` to set `NODE_ENV=production` and a generated `SESSION_SECRET` ([see Section 2](#generate-session-secret)):
   ```env
   NODE_ENV=production
   PORT=3000
   SESSION_SECRET=your_64_character_hex_secret
   ```

3. **Build & Start with Docker Compose:**
   ```bash
   docker compose up -d --build
   ```
   Verify health status and access the app at `http://<server-ip>:3000`:
   ```bash
   docker compose ps
   curl http://127.0.0.1:3000/api/health
   ```

4. **Routine Docker Operations:**
   - Tail logs: `docker compose logs -f`
   - Stop container: `docker compose down`
   - Upgrade to latest commit: `git pull && docker compose up -d --build`

5. **Standalone Docker (Without Compose):**
   ```bash
   docker build -t payroll-ms .
   docker run -d --name payroll-ms \
     -p 3000:3000 \
     -e SESSION_SECRET=your_64_character_hex_secret \
     -v payroll_data:/app/data \
     --restart unless-stopped \
     payroll-ms
   ```

---

### 4.2 Linux VPS with PM2 & Nginx (Custom Domain + TLS)

Recommended for standalone Ubuntu/Debian servers requiring a custom domain, HTTPS, and automated process restarts.

1. **Install Node.js 22+, Git & PM2:**
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt install -y nodejs git
   sudo npm install -g pm2
   ```

2. **Clone, Install, Build & Configure `.env`:**
   ```bash
   sudo mkdir -p /var/www
   cd /var/www
   sudo git clone https://github.com/tufaful/PayrollMS.git payroll-ms
   sudo chown -R $USER:$USER /var/www/payroll-ms
   cd payroll-ms
   npm install
   npm run build
   ```
   Create `.env` ([generate secret](#generate-session-secret)) with restricted file permissions:
   ```bash
   cat << 'EOF' > .env
   NODE_ENV=production
   PORT=3000
   SESSION_SECRET=your_64_character_hex_secret
   EOF
   chmod 600 .env
   ```

3. **Start & Register Process Startup with PM2:**
   ```bash
   pm2 start server.ts --interpreter ./node_modules/.bin/tsx --name "corporate-payroll"
   pm2 startup
   pm2 save
   ```
   *(Run the `sudo` command printed by `pm2 startup` before running `pm2 save`.)*

4. **Configure Nginx Reverse Proxy:**
   ```bash
   sudo apt install -y nginx
   ```
   Create `/etc/nginx/sites-available/payroll`:
   ```nginx
   server {
       listen 80;
       server_name payroll.yourcompany.com;

       client_max_body_size 100M;

       location / {
           proxy_pass http://127.0.0.1:3000;
           proxy_http_version 1.1;
           proxy_set_header Upgrade $http_upgrade;
           proxy_set_header Connection 'upgrade';
           proxy_set_header Host $host;
           proxy_cache_bypass $http_upgrade;
           proxy_set_header X-Real-IP $remote_addr;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
           proxy_set_header X-Forwarded-Proto $scheme;
       }
   }
   ```
   Enable the site and reload Nginx:
   ```bash
   sudo ln -s /etc/nginx/sites-available/payroll /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl restart nginx
   ```

5. **Provision TLS Certificate (Certbot):**
   Ensure your domain's DNS `A` record points to your VPS IP, then run:
   ```bash
   sudo apt install -y certbot python3-certbot-nginx
   sudo certbot --nginx -d payroll.yourcompany.com
   ```

6. **PM2 Operations & Upgrades:**
   - Status & logs: `pm2 status` / `pm2 logs corporate-payroll`
   - Upgrade release:
     ```bash
     cd /var/www/payroll-ms && git pull && npm install && npm run build && pm2 restart corporate-payroll
     ```

---

### 4.3 On-Premise / Office LAN (Direct Node.js)

For running directly on an office server or workstation (Windows, macOS, or Linux) over a local network without Docker.

1. **Install Node.js `v22.5.0+`** from [nodejs.org](https://nodejs.org/).
2. **Clone & Install:**
   ```bash
   git clone https://github.com/tufaful/PayrollMS.git
   cd PayrollMS
   npm install
   ```
3. **Configure `.env`:**
   Create `.env` in the project root ([generate secret](#generate-session-secret)):
   ```env
   NODE_ENV=production
   PORT=3000
   SESSION_SECRET=your_64_character_hex_secret
   ```
4. **Build Frontend & Start Server:**
   ```bash
   npm run build
   npm start
   ```
   *(If `NODE_ENV=production` is not in `.env`, pass it explicitly: `NODE_ENV=production npm start` on Linux/macOS, `set NODE_ENV=production&& npm start` on Windows CMD, or `$env:NODE_ENV="production"; npm start` in PowerShell.)*

5. **Access on Office LAN:**
   - On host machine: `http://localhost:3000`
   - On LAN workstations: `http://<host-local-ip>:3000` *(allow inbound TCP port `3000` in Windows Defender / OS firewall if needed).*

---

### 4.4 Managed PaaS (Railway, Render, Fly.io)

1. **Build Configuration:**
   - **Docker (Recommended):** Point the service at the root `Dockerfile`.
   - **Node Buildpack:** Require Node.js `22.5+`, set Build Command to `npm install && npm run build`, and Start Command to `npm start`.
2. **Persistent Disk:**
   Mount a persistent volume at **`/app/data`** (or set `PAYROLL_DB_PATH` to a path inside your mounted disk, e.g., `/var/data/payroll.db`).
3. **Environment & Healthcheck:**
   - Configure `NODE_ENV=production` and `SESSION_SECRET` ([generate secret](#generate-session-secret)).
   - Set the platform healthcheck path to **`/api/health`**.

---

## 5. Automated Database Backups (WAL-Safe)

SQLite operates in `WAL` mode (`data/payroll.db-wal` and `data/payroll.db-shm` are created alongside `data/payroll.db`). Never copy `data/payroll.db` with plain `cp` while the server is running; use SQLite's `.backup` command or the **Backup & Restore** tab in the UI.

Install `sqlite3` on Ubuntu/Debian and schedule a nightly cron backup:

```bash
sudo apt install -y sqlite3
```

Add via `crontab -e` (daily at 02:00):

```cron
0 2 * * * mkdir -p /var/backups && sqlite3 /var/www/payroll-ms/data/payroll.db ".backup '/var/backups/payroll_$(date +\%F).db'"
```

---

## 6. Verification & Troubleshooting

| Symptom | Cause | Resolution |
| :--- | :--- | :--- |
| `ERR_UNKNOWN_BUILTIN_MODULE: No such built-in module: node:sqlite` | Node.js version is older than `22.5.0` | Upgrade to Node.js `v22.5.0+` (`node -v`). |
| `ENOENT: no such file or directory, stat '.../dist/index.html'` | Server started with `NODE_ENV=production` before building frontend | Run `npm run build` prior to `npm start`. |
| Users logged out after every server restart | `SESSION_SECRET` is empty (ephemeral key generated per boot) | Set a 64-character `SESSION_SECRET` in `.env`. |
| Initial Admin setup screen not shown | `ADMIN_PASSCODE` is set in `.env` or users already exist in `data/payroll.db` | Clear `ADMIN_PASSCODE` in `.env` or remove `data/payroll.db*` on a fresh test setup. |
| `GET /api/health` check | Confirms Express + SQLite connectivity | Returns `200 OK` with `{"ok":true,"status":"healthy"}`. |
