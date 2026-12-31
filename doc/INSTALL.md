# Installation & Deployment Guide

This guide walks administrators and office IT operators through installing, configuring, and launching the **Corporate HR, Attendance & Payroll Management System** on a local computer, office network (LAN), Docker container, Linux server, or cloud host.

Once installed, share the step-by-step A-to-Z User Handbooks with your HR, Accounts, and Payroll operators:
- **English Edition:** [USER_GUIDE_EN.md](USER_GUIDE_EN.md)
- **বাংলা সংস্করণ (Bengali Edition):** [USER_GUIDE_BN.md](USER_GUIDE_BN.md)

> **Storage Requirement:** All company, attendance, and payroll records are saved on disk (`data/payroll.db` by default). Always install on a computer, server, or cloud host with persistent file storage (stateless serverless platforms such as Vercel or Netlify are not supported).

---

## Table of Contents

- [1. Before You Begin (Prerequisites)](#1-before-you-begin-prerequisites)
- [2. Environment Settings (.env)](#2-environment-settings-env)
- [3. Quick Local Setup & First-Time Onboarding](#3-quick-local-setup--first-time-onboarding)
- [4. Production Deployment Options](#4-production-deployment-options)
  - [4.1 Docker & Docker Compose (Recommended)](#41-docker--docker-compose-recommended)
  - [4.2 Linux Server with PM2 & Nginx (Custom Domain + HTTPS)](#42-linux-server-with-pm2--nginx-custom-domain--https)
  - [4.3 Office Server / Shared LAN PC](#43-office-server--shared-lan-pc)
  - [4.4 Cloud Hosting (Railway, Render, Fly.io)](#44-cloud-hosting-railway-render-flyio)
- [5. Automated Daily Server Backups](#5-automated-daily-server-backups)
- [6. Troubleshooting & Health Checks](#6-troubleshooting--health-checks)

---

## 1. Before You Begin (Prerequisites)

- **Node.js `22.5.0` or newer** *(required for built-in SQLite storage)* — download from [nodejs.org](https://nodejs.org/)
- **npm `9.0.0` or newer** *(included with Node.js)*
- **Git** *(optional, for cloning updates cleanly)*

Check your installed versions in a terminal/command prompt:

```bash
node -v   # Must show v22.5.0 or higher
npm -v
```

*(If you plan to run via Docker Compose only, Docker includes the required Node.js version automatically.)*

---

## 2. Environment Settings (.env)

Copy `.env.example` to `.env` in the project folder:

```bash
# Linux / macOS / Git Bash
cp .env.example .env

# Windows Command Prompt
copy .env.example .env
```

Open `.env` in a text editor and review the available settings:

| Setting | What It Controls | Recommended Value |
| :--- | :--- | :--- |
| `PORT` | Web port the software runs on | `3000` |
| `NODE_ENV` | Mode (`development` or `production`) | `production` for live office use |
| `SESSION_SECRET` | Signs auth/re-auth tokens and encrypts stored 2FA secrets (falls back to persistent DB keys if unset) | Generate a 64-character random key *(recommended in production)* |
| `PAYROLL_DB_PATH` | Where your company database is saved | `data/payroll.db` (`/app/data/payroll.db` in Docker) |
| `DEMO_DB_PATH` | Optional custom path to the standalone demo snapshot | Leave unset to use the included `samples/demo.db` |
| `ADMIN_PASSCODE` | Optional fixed passcode login for `admin` (skips the initial Admin setup form while set) | Leave empty to create your own Admin username & password on screen |
| `APP_URL` | Your live web address (optional) | e.g., `https://payroll.yourcompany.com` |

<a id="generate-session-secret"></a>
### How to Generate `SESSION_SECRET` (Required for Live Use)

Run either command below once and paste the resulting string into `.env`:

```bash
# Works on Windows, macOS, and Linux
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# Alternative on Linux / macOS / Git Bash
openssl rand -hex 32
```

Example `.env` for production:

```env
NODE_ENV=production
PORT=3000
SESSION_SECRET=paste_your_generated_64_character_hex_key_here
```

---

## 3. Quick Local Setup & First-Time Onboarding

1. **Download & Install Dependencies:**
   ```bash
   git clone https://github.com/tufaful/PayrollMS.git
   cd PayrollMS
   npm install
   ```

2. **Start the Application:**
   ```bash
   npm run dev
   ```
   Once started, open **`http://localhost:3000`** in Chrome, Edge, or any modern browser.

3. **Create Your Administrator Account:**
   - On a brand-new installation (with `ADMIN_PASSCODE` empty), the **Create Initial Admin Account** form opens automatically.
   - Choose your admin username, display name, and a strong password (at least 8 characters with letters and numbers).

4. **Choose Demo Showcase or Fresh Clean Start (Onboarding Pop-Up):**
   Because the software ships with **zero pre-seeded sample employees**, an onboarding pop-up appears the first time an Administrator signs in:
   - **Load Demo Showcase (`demo.db`):** Loads `samples/demo.db` with 100 sample employees, company logo, Bank Advice signatories, 3 company Bank/MFS accounts, custom payment method & role, November 2026 (Locked & Paid), and December 2026 (Active & partially Paid) so you can explore every report and export immediately.
   - **Skip & Start Fresh Clean:** Leaves employee, attendance, and payroll lists completely empty (`0` records) while keeping ready-to-use default departments, salary grades, shifts, and roles so you can set up your own organization right away.

   > **Note:** You can switch anytime later! Under **Backup & Restore**, click **Load Demo Showcase (`demo.db`)** to explore the demo, or click **Reset to Clean Defaults** when ready to start entering real company records.

5. **Recommended First-Time Company Setup Order:**
   - **Settings → Company & Preferences:** Enter your company name, address, logo (`PNG`/`JPG`/`WebP`), currency, preferred language (`English` or `বাংলা`), and **Auto-Logout on Inactivity** timeout (`15 minutes` default).
   - **Settings → Payroll Defaults & Shifts & Schedules:** Verify weekly holidays, overtime formulas, payable-day rules, and shift timings (enable **Night Shift** where applicable).
   - **Settings → Banking & Payment:** Add your company payroll Bank/MFS accounts, custom payment methods, and Bank Advice signatories.
   - **Settings → Users & Roles & Account Security:** Create accounts for HR, Accounts, or Department Supervisors with tailored module and department permissions, and optionally enable **Two-Factor Authentication (2FA)** from the top-bar key icon.
   - **Employees → Attendance → Payroll → Reports:** Add or import staff, upload ZKTeco/AttendGate/Excel attendance logs, calculate OT/bonuses, issue Salary Slips & Bank Advice letters, and track Paid/Unpaid disbursements.

6. **Test Production Build Locally (Optional):**
   ```bash
   npm run lint
   npm run build
   NODE_ENV=production npm start
   ```

---

## 4. Production Deployment Options

For daily company use, run the application in production mode (`NODE_ENV=production`), where a single process serves the web interface and manages the database on port `3000`.

| Deployment Option | Best For | Where Data Is Saved | Web Address & HTTPS |
| :--- | :--- | :--- | :--- |
| **4.1 Docker & Docker Compose** *(Recommended)* | Fast, clean server deployment | Docker volume (`/app/data`) | Direct port or proxy |
| **4.2 Linux VPS (PM2 + Nginx)** | Company cloud server with custom domain | `data/payroll.db` on server disk | Custom domain + free Let's Encrypt HTTPS |
| **4.3 Office Server / LAN PC** | In-house office use without internet | Local folder (`data/payroll.db`) | `http://<office-pc-ip>:3000` |
| **4.4 Cloud PaaS** | Railway, Render, Fly.io | Mounted persistent disk (`/app/data`) | Platform-managed HTTPS |

---

### 4.1 Docker & Docker Compose (Recommended)

The project includes a ready-to-use `Dockerfile` and `docker-compose.yml` with persistent data storage (`/app/data`) and automatic health checks.

1. **Install Docker & Compose (Ubuntu / Debian):**
   ```bash
   sudo apt update && sudo apt install -y docker.io docker-compose-v2 git
   sudo systemctl enable --now docker
   sudo usermod -aG docker $USER
   ```
   *(Sign out and back in so Docker permissions apply.)*

2. **Prepare `.env`:**
   ```bash
   git clone https://github.com/tufaful/PayrollMS.git
   cd PayrollMS
   cp .env.example .env
   ```
   Set `NODE_ENV=production` and a generated `SESSION_SECRET` ([Section 2](#generate-session-secret)) inside `.env`.

3. **Launch the Container:**
   ```bash
   docker compose up -d --build
   ```
   Confirm the service is healthy and open `http://<server-ip>:3000`:
   ```bash
   docker compose ps
   curl http://127.0.0.1:3000/api/health
   ```

4. **Everyday Docker Commands:**
   - View logs: `docker compose logs -f`
   - Stop service: `docker compose down`
   - Update to a newer release: `git pull && docker compose up -d --build`

5. **Single-Command Docker Run (Without Compose):**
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

### 4.2 Linux Server with PM2 & Nginx (Custom Domain + HTTPS)

Ideal when hosting on an Ubuntu/Debian server with a domain such as `payroll.yourcompany.com`.

1. **Install Node.js 22+, Git & PM2:**
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt install -y nodejs git
   sudo npm install -g pm2
   ```

2. **Install & Build Application:**
   ```bash
   sudo mkdir -p /var/www
   cd /var/www
   sudo git clone https://github.com/tufaful/PayrollMS.git payroll-ms
   sudo chown -R $USER:$USER /var/www/payroll-ms
   cd payroll-ms
   npm install
   npm run build
   ```
   Create `.env` with your generated `SESSION_SECRET`:
   ```bash
   cat << 'EOF' > .env
   NODE_ENV=production
   PORT=3000
   SESSION_SECRET=your_64_character_hex_secret
   EOF
   chmod 600 .env
   ```

3. **Keep Running Automatically with PM2:**
   ```bash
   pm2 start server.ts --interpreter ./node_modules/.bin/tsx --name "corporate-payroll"
   pm2 startup
   pm2 save
   ```
   *(If `pm2 startup` prints a `sudo ...` command, run that command before `pm2 save`.)*

4. **Configure Nginx Web Proxy:**
   ```bash
   sudo apt install -y nginx
   ```
   Create `/etc/nginx/sites-available/payroll` *(replace `payroll.yourcompany.com` with your domain)*:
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
   Enable and reload Nginx:
   ```bash
   sudo ln -s /etc/nginx/sites-available/payroll /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl restart nginx
   ```

5. **Enable Free HTTPS Certificate (Let's Encrypt):**
   Point your domain's DNS `A` record to the server IP, then run:
   ```bash
   sudo apt install -y certbot python3-certbot-nginx
   sudo certbot --nginx -d payroll.yourcompany.com
   ```

6. **Updating Later:**
   ```bash
   cd /var/www/payroll-ms && git pull && npm install && npm run build && pm2 restart corporate-payroll
   ```

---

### 4.3 Office Server / Shared LAN PC

Run directly on a dedicated Windows, macOS, or Linux office computer so HR and Accounts PCs on the same Wi-Fi/LAN can log in through their browsers.

1. Install **Node.js `22.5.0+`** from [nodejs.org](https://nodejs.org/).
2. Download the project folder and run `npm install`.
3. Create `.env` ([Section 2](#generate-session-secret)):
   ```env
   NODE_ENV=production
   PORT=3000
   SESSION_SECRET=your_64_character_hex_secret
   ```
4. Build and start:
   ```bash
   npm run build
   npm start
   ```
   *(If `NODE_ENV=production` is not in `.env`, use `NODE_ENV=production npm start` on Linux/macOS, `set NODE_ENV=production&& npm start` in Windows CMD, or `$env:NODE_ENV="production"; npm start` in PowerShell.)*
5. **Connect From Office Computers:**
   - On the host PC: `http://localhost:3000`
   - On other office PCs: `http://<host-local-ip>:3000` *(allow inbound port `3000` in your OS firewall if blocked)*.

---

### 4.4 Cloud Hosting (Railway, Render, Fly.io)

1. **Deploy Method:** Point to the included `Dockerfile` *(recommended)*, or configure Node `22.5+` with Build Command `npm install && npm run build` and Start Command `npm start`.
2. **Attach Persistent Storage:** Mount a persistent volume at `/app/data` (or set `PAYROLL_DB_PATH` inside your mounted disk, e.g., `/var/data/payroll.db`) so records are preserved across deploys.
3. **Environment & Health Check:** Set `NODE_ENV=production`, a 64-character `SESSION_SECRET`, and configure the platform health check path to `/api/health`.

---

## 5. Automated Daily Server Backups

In addition to downloading `.db` or `.json` backups anytime from **Backup & Restore**, IT administrators on Linux servers can schedule safe nightly backups without stopping the software.

*(Never copy `data/payroll.db` directly with `cp` while the software is running—always use `sqlite3 .backup` or the in-app **Download Database (.db)** button.)*

```bash
sudo apt install -y sqlite3
```

Open `crontab -e` and add a nightly 2:00 AM backup task:

```cron
0 2 * * * mkdir -p /var/backups && sqlite3 /var/www/payroll-ms/data/payroll.db ".backup '/var/backups/payroll_$(date +\%F).db'"
```

---

## 6. Troubleshooting & Health Checks

| Problem | Likely Cause | How to Fix |
| :--- | :--- | :--- |
| `No such built-in module: node:sqlite` | Installed Node.js is older than `22.5.0` | Install Node.js `v22.5.0` or newer and verify with `node -v`. |
| Missing `dist/index.html` error on startup | Started production mode before building the interface | Run `npm run build` once before `npm start`. |
| Users are signed out whenever the server restarts | `SESSION_SECRET` is missing in `.env` | Set a fixed 64-character `SESSION_SECRET` in `.env` and restart. |
| Initial Admin form does not appear | `ADMIN_PASSCODE` is configured in `.env`/secrets, or a user already exists in DB | Clear `ADMIN_PASSCODE` from `.env`/environment secrets if you want the UI Initial Admin Setup screen on a clean database. |
| Onboarding pop-up does not show `demo.db` button | `samples/demo.db` is missing or moved | Ensure `samples/demo.db` exists (or set `DEMO_DB_PATH` in `.env`). |
| Sign-in shows `Too Many Requests` | Too many wrong password or 2FA attempts from the same IP (cooldown active) | Wait 15 minutes or ask an Admin to check and **Unlock** the account under **Users & Roles**. |
| User lost their 2FA phone & backup codes | Authenticator app unavailable on next login | Ask an Admin to open **Settings → Users & Roles**, click **Reset 2FA** next to the user, and confirm identity. |
| Password prompt appears before lock/disbursement/backup | Sensitive Action Re-Authentication policy | Enter your current password (and 2FA code if enabled) to confirm sensitive payroll, user, banking, or backup actions. |
| Company logo or photo upload fails | Unsupported file format (e.g., SVG) | Save the logo or photo as `PNG`, `JPG`, or `WebP` and upload again. |
| Biometric or Excel upload rejected for size | Individual file uploads are capped at 15 MB | Split oversized attendance spreadsheets by date range or department. |
| Disbursement screen asks for a company account | No company payroll Bank/MFS account added yet | Open **Settings → Banking & Payment** and add at least one source account. |
| Quick server status check | Verify the app and database are healthy | Open `/api/health` — healthy response is `{"ok":true,"status":"healthy"}`. |
