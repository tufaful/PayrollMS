# Setup & Installation Guide

This guide explains how to install and start the **Corporate HR, Attendance & Payroll Management System** on an office computer, local network, Docker, Linux server, or cloud host. We kept every step clear so you can follow along even if you are not a software developer.

After setup, share the everyday handbooks with your team:
- **English User Guide:** [USER_GUIDE_EN.md](USER_GUIDE_EN.md)
- **বাংলা ব্যবহারকারীর গাইড (Bengali):** [USER_GUIDE_BN.md](USER_GUIDE_BN.md)
- **Security & Access Control Guide:** [SECURITY.md](SECURITY.md)

> **Where Your Data Lives:** All records are saved safely in a file called `data/payroll.db`, and uploaded employee documents are kept in `data/employee-documents/`. Always run the software on a computer or server that keeps files permanently. *(When you download a backup from inside the app, your uploaded employee documents are packed inside it automatically.)*

---

## Contents

- [1. What You Need First](#1-what-you-need-first)
- [2. Basic Settings File (`.env`)](#2-basic-settings-file-env)
- [3. Quick Start on Your Computer & First Login](#3-quick-start-on-your-computer--first-login)
- [4. Running It for Your Whole Office or Online](#4-running-it-for-your-whole-office-or-online)
  - [4.1 Docker (Easiest for Servers)](#41-docker-easiest-for-servers)
  - [4.2 Linux Server With Your Own Domain & HTTPS](#42-linux-server-with-your-own-domain--https)
  - [4.3 Shared Office Computer (Same Wi-Fi / LAN)](#43-shared-office-computer-same-wi-fi--lan)
  - [4.4 Cloud Hosting (Railway, Render, Fly.io)](#44-cloud-hosting-railway-render-flyio)
- [5. Automatic Daily Backups (Optional)](#5-automatic-daily-backups-optional)
- [6. Common Problems & Simple Fixes](#6-common-problems--simple-fixes)

---

## 1. What You Need First

- **Node.js `22.18.0` or newer** *(recommended)* — download the LTS installer from [nodejs.org](https://nodejs.org/). *(Built-in `node:sqlite` requires `22.5+`; direct unflagged `npm start` / `node server.ts` requires `22.18+`. On Node `22.5–22.17`, run `npx tsx server.ts` instead. Not needed if you use Docker only.)*
- **Git** *(optional)* — makes it easy to download updates later.

To check your Node.js version, open your terminal or Command Prompt and type:

```bash
node -v   # Recommended: v22.18.0 or higher (minimum v22.5.0 with tsx)
npm -v
```

---

## 2. Basic Settings File (`.env`)

Make a copy of `.env.example` and name it `.env`:

```bash
# Linux / macOS / Git Bash
cp .env.example .env

# Windows Command Prompt
copy .env.example .env
```

Open `.env` in Notepad (or any text editor). Here is what each line means in plain language:

| Setting | What It Does | Recommended |
| :--- | :--- | :--- |
| `PORT` | The port number used to open the software | `3000` |
| `NODE_ENV` | `development` for testing, `production` for real daily use | `production` for live use |
| `SESSION_SECRET` | Private secret key for signing logins and encrypting 2FA secrets (falls back to a generated key stored in SQLite `meta` if blank; setting an explicit key is strongly recommended in production) | Generate a random key below |
| `PAYROLL_DB_PATH` | Where your database file is saved | `data/payroll.db` |
| `DEMO_DB_PATH` | Custom location for the demo data file (optional) | Leave blank to use bundled `samples/demo.db` |
| `ADMIN_PASSCODE` | Optional single passcode login instead of creating an Admin username/password | Leave blank (recommended) |
| `APP_URL` | Your company web address (optional, passed in Docker Compose) | e.g., `https://payroll.yourcompany.com` |

<a id="generate-session-secret"></a>
### Creating a Private Secret Key (`SESSION_SECRET`)

Run either command once, copy the random text it prints, and paste it after `SESSION_SECRET=` inside `.env`:

```bash
# Works on Windows, macOS, and Linux
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# Alternative on Linux / macOS / Git Bash
openssl rand -hex 32
```

Example `.env` file for daily company use:

```env
NODE_ENV=production
PORT=3000
SESSION_SECRET=paste_your_generated_random_key_here
```

---

## 3. Quick Start on Your Computer & First Login

1. **Download the software and install its parts:**
   ```bash
   git clone https://github.com/tufaful/PayrollMS.git
   cd PayrollMS
   npm install
   ```
   *(A `package-lock.json` file is included to pin exact dependency versions and enable `npm audit`. If an older npm version shows peer dependency warnings, run `npm install --legacy-peer-deps`.)*

2. **Start the software:**
   ```bash
   npm run dev
   ```
   Open **`http://localhost:3000`** in Chrome, Edge, or any modern browser.

3. **Create Your First Admin Account:**
   - The **Create Initial Admin Account** screen opens automatically.
   - Type a username (for example, `admin`), a display name, and a strong password (at least 8 characters with letters and numbers).

4. **Pick Demo Data or Start Fresh:**
   The first time you sign in as Admin, a welcome window asks how you want to begin:
   - **Load Demo Data (`demo.db`):** Loads the bundled sample company (**Apex Knitwear & Apparel Ltd.**) from `samples/demo.db` (or `DEMO_DB_PATH`) with **100 employees** (95 active + 5 separated for F&F demos) covering all **9 departments, 20 designations, 12 grades, 3 shifts, 6 payment methods, 4 roles**, company logo, Bank/MFS accounts, signatories, **November 2026** (30 days, locked & paid), **December 2026** (31 days, open & partially paid), and **January 2027** (published 31-day shift roster ready for `samples/1_attlog.dat` import)—plus all 7 leave types (`approved`/`pending`/`rejected`), loans (`active`/`paused`/`paid` with interest), recurring items, arrears, increments, PF profit/withdrawal, TDS challans, 2 F&F settlements, and **10 sample PDF documents** across all 9 departments. *(Regenerate both `samples/demo.db` and `samples/1_attlog.dat` anytime with `npx tsx scripts/generateDemoDb.ts`.)*
   - **Skip & Start Fresh:** Starts with **zero employees** while keeping default departments, shifts, and salary grades ready for your own company.

   > **Tip:** You can switch between demo data and a clean start anytime under **Backup & Restore**. Your login accounts stay untouched.

5. **Recommended First-Day Setup Order (9 Grouped Settings Tabs):**
   - **Settings → General & Rules:** Set your company name, address, logo (`PNG`, `JPG`, or `WebP`), currency, and language (`English` or `বাংলা`) in **Company & Preferences**; configure weekly holidays, overtime, payable days, Tax (TDS), PF, and Late Penalty rules in **Payroll Defaults**; review month-specific overrides in **Monthly Payroll & Holidays**.
   - **Settings → Workforce Structure:** Set up **Departments**, **Designations**, **Salary Structure** (including RMG Gazette 2023 grades), and **Shifts & Schedules** (also reachable via **Shifts & Duty Roster → Shift Definitions**).
   - **Settings → Banking & Security:** Add company Bank/MFS accounts, custom payment methods, and Bank Advice signatories under **Banking & Payment**; then open **Users, Roles & Security** (`Users Directory`, `Roles & Permissions` across the 15-module matrix, and `Sessions & Logs` for the **Global Idle Auto-Logout Policy**—default `15 minutes`), and turn on **Two-Step Login (2FA)** from the top key icon if desired.
   - **Daily Work:** Add or import employees, plan **Shifts & Duty Roster**, upload biometric punch logs, approve leaves/Comp-Off, review OT/bonuses/**Recurring & Arrears**, check the **Salary Sheet**, print **Salary Slips**, pay via **Salary Disbursement**, manage **PF & Income Tax** challans/passbooks, and export **Reports**.

6. **Running in Live Mode on This Computer (Optional):**
   ```bash
   npm test          # Run automated payroll, auth & RBAC/security tests (55/55 passing across 10 suites)
   npm run lint      # Verify TypeScript types (tsc --noEmit)
   npm run build     # Prepare the live frontend bundle
   NODE_ENV=production npm start
   ```

---

## 4. Running It for Your Whole Office or Online

| Option | Best For | Where Data Is Saved | How Users Open It |
| :--- | :--- | :--- | :--- |
| **4.1 Docker** *(Recommended)* | Fast, clean server setup | Docker volume (`/app/data`) | `http://<server-ip>:3000` or domain |
| **4.2 Linux Server (PM2 + Nginx)** | Online server with custom domain | `data/payroll.db` on disk | `https://payroll.yourcompany.com` |
| **4.3 Shared Office PC** | Office Wi-Fi / LAN without internet | Local `data/` folder | `http://<office-pc-ip>:3000` |
| **4.4 Cloud Hosting** | Railway, Render, Fly.io | Attached persistent disk (`/app/data`) | Platform web link (HTTPS) |

---

### 4.1 Docker (Easiest for Servers)

The project includes a verified `Dockerfile` and `docker-compose.yml` so the production image builds cleanly and keeps your data safe inside `/app/data`.

1. **Install Docker (Ubuntu / Debian):**
   ```bash
   sudo apt update && sudo apt install -y docker.io docker-compose-v2 git
   sudo systemctl enable --now docker
   sudo usermod -aG docker $USER
   ```
   *(Sign out and sign back in once so Docker permissions take effect.)*

2. **Create `.env`:**
   ```bash
   git clone https://github.com/tufaful/PayrollMS.git
   cd PayrollMS
   cp .env.example .env
   ```
   Set `NODE_ENV=production` and paste your generated `SESSION_SECRET` ([Section 2](#generate-session-secret)).

3. **Start the Software:**
   ```bash
   docker compose up -d --build
   ```
   Check that it is running and open `http://<server-ip>:3000`:
   ```bash
   docker compose ps
   curl http://127.0.0.1:3000/api/health
   ```

4. **Useful Everyday Commands:**
   - See live messages: `docker compose logs -f`
   - Stop the software: `docker compose down`
   - Install a newer update: `git pull && docker compose up -d --build`

5. **Run Without Docker Compose (Single Command):**
   ```bash
   docker build -t payroll-ms .
   docker run -d --name payroll-ms \
     -p 3000:3000 \
     -e SESSION_SECRET=your_generated_random_key \
     -v payroll_data:/app/data \
     --restart unless-stopped \
     payroll-ms
   ```

---

### 4.2 Linux Server With Your Own Domain & HTTPS

Best when you want staff to open a secure link such as `https://payroll.yourcompany.com`.

1. **Install Node.js 22+, Git & PM2:**
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt install -y nodejs git
   sudo npm install -g pm2
   ```

2. **Download & Prepare the Software:**
   ```bash
   sudo mkdir -p /var/www
   cd /var/www
   sudo git clone https://github.com/tufaful/PayrollMS.git payroll-ms
   sudo chown -R $USER:$USER /var/www/payroll-ms
   cd payroll-ms
   npm install
   npm run build
   ```
   Create `.env`:
   ```bash
   cat << 'EOF' > .env
   NODE_ENV=production
   PORT=3000
   SESSION_SECRET=your_generated_random_key
   EOF
   chmod 600 .env
   ```

3. **Keep It Running Automatically (PM2):**
   ```bash
   pm2 start server.ts --interpreter node --name "corporate-payroll"
   pm2 startup
   pm2 save
   ```
   *(If `pm2 startup` shows a command to run, copy and run it before `pm2 save`. On Node `22.5–22.17`, use `pm2 start npx --name "corporate-payroll" -- tsx server.ts` instead.)*

4. **Connect Your Domain (Nginx):**
   ```bash
   sudo apt install -y nginx
   ```
   Create `/etc/nginx/sites-available/payroll` *(replace `payroll.yourcompany.com` with your own domain)*:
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
   Turn it on and restart Nginx:
   ```bash
   sudo ln -s /etc/nginx/sites-available/payroll /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl restart nginx
   ```

5. **Turn On Free HTTPS (Lock Icon):**
   Point your domain to the server IP address, then run:
   ```bash
   sudo apt install -y certbot python3-certbot-nginx
   sudo certbot --nginx -d payroll.yourcompany.com
   ```

6. **Updating Later:**
   ```bash
   cd /var/www/payroll-ms && git pull && npm install && npm run build && pm2 restart corporate-payroll
   ```

---

### 4.3 Shared Office Computer (Same Wi-Fi / LAN)

Run on one office computer so HR and Accounts PCs on the same Wi-Fi or cable network can open it in their browser.

1. Install **Node.js `22.18.0+`** from [nodejs.org](https://nodejs.org/).
2. Download the project folder and run `npm install`.
3. Create `.env` ([Section 2](#generate-session-secret)):
   ```env
   NODE_ENV=production
   PORT=3000
   SESSION_SECRET=your_generated_random_key
   ```
4. Build and start:
   ```bash
   npm run build
   npm start
   ```
   *(If you didn't put `NODE_ENV=production` in `.env`, run `NODE_ENV=production npm start` on Linux/macOS, `set NODE_ENV=production&& npm start` on Windows CMD, or `$env:NODE_ENV="production"; npm start` in PowerShell.)*
5. **Open It From Office PCs:**
   - On the main computer: `http://localhost:3000`
   - On other office computers: `http://<main-computer-ip>:3000` *(if blocked, allow port `3000` in your computer's firewall).*

---

### 4.4 Cloud Hosting (Railway, Render, Fly.io)

1. Use the included `Dockerfile` *(easiest)*, or set Build Command `npm install && npm run build` and Start Command `npm start`.
2. **Attach permanent storage** at `/app/data` so your database and employee documents are never lost during updates.
3. Add `NODE_ENV=production`, a random `SESSION_SECRET`, and set the health check link to `/api/health`.

---

## 5. Automatic Daily Backups (Optional)

You can always download a complete backup (including employee documents) from **Backup & Restore** inside the software. On Linux servers, your IT team can also schedule an automatic nightly database backup at 2:00 AM without stopping the app:

*(Don't copy `data/payroll.db` directly while the app is open—use `sqlite3 .backup` or the in-app **Download Database (.db)** button.)*

```bash
sudo apt install -y sqlite3
```

Open `crontab -e` and add:

```cron
0 2 * * * mkdir -p /var/backups && sqlite3 /var/www/payroll-ms/data/payroll.db ".backup '/var/backups/payroll_$(date +\%F).db'"
```

---

## 6. Common Problems & Simple Fixes

| Problem | Why It Happens | Easy Fix |
| :--- | :--- | :--- |
| Error saying `node:sqlite` is missing | Node.js is older than `22.5.0` | Install Node.js `v22.18.0+` from nodejs.org and check with `node -v`. |
| Syntax/TypeScript error when running `npm start` | Node.js is between `22.5` and `22.17` (native unflagged TypeScript requires `22.18+`) | Upgrade to Node.js `v22.18.0+`, or start the server with `NODE_ENV=production npx tsx server.ts`. |
| Missing `dist/index.html` message | Live mode was started before building | Run `npm run build` first, then run `npm start`. |
| `SESSION_SECRET` is blank in `.env` | App falls back to an auto-generated key stored inside `payroll.db` | Set a fixed random `SESSION_SECRET` in `.env` for production so session signing and 2FA encryption keys stay separate from the database file. |
| First-time Admin form does not show | `ADMIN_PASSCODE` is set in `.env`, or an Admin already exists | Remove `ADMIN_PASSCODE` from `.env` if you want the Admin sign-up screen on a fresh database. |
| **Load Demo Data** button is missing | Custom `DEMO_DB_PATH` is invalid or `samples/demo.db` was removed | Clear `DEMO_DB_PATH` or run `npx tsx scripts/generateDemoDb.ts` to recreate both `samples/demo.db` and `samples/1_attlog.dat`. |
| "Too Many Requests" (`429`) / Account Locked | Too many failed password or 2FA challenge tries in a short time | Wait 15 minutes, or ask an Admin to click **Unlock** under **Settings → Users, Roles & Security → Users Directory**. |
| `403` error on global settings, shifts, month lock, selective month cleanup, or backups | User account is restricted to specific departments (`Department Scope`) | By design, company-wide rules, shared shifts, banking accounts, selective month cleanup, backups, restores, and resets require a company-wide account. See [SECURITY.md](SECURITY.md). |
| User lost phone and backup codes (2FA) | Can't enter the 6-digit login code | Ask an Admin to open **Settings → Users, Roles & Security → Users Directory**, click **Manage** next to the user, and click **Reset 2FA**. |
| Same 6-digit 2FA code rejected twice | Each code can only be used once for safety | Wait a few seconds for the next 6-digit code in your app and type that one. |
| Asked for password again inside the app | Extra safety check for important actions | Enter your password (and 2FA code if enabled) to confirm locking months, paying salaries, backups, resets, or loading demo data. |
| Employee document won't upload | File is too big or wrong type | Use **PDF, JPG, PNG, or WebP** under **5 MB**. |
| Logo or photo won't upload | Unsupported format (such as SVG) | Save the image as **PNG**, **JPG**, or **WebP** and try again. |
| Biometric or Excel file won't upload | File exceeds **50 MB** (biometric / attendance Excel) or **15 MB** (employee / OT / bonus Excel), or month is invalid | Split very large files by month or department and make sure the month is selected properly. Biometric and attendance Excel files up to **50 MB** upload automatically in **5,000-row batches**. |
| JSON backup won't restore | File exceeds **50 MB** JSON upload cap | Use the binary `.db` backup format instead (supports up to **100 MB** and uses less memory). |
| Bank Disbursement asks for an account | No company payroll account added yet | Go to **Settings → Banking & Payment** and add at least one company Bank or MFS account. |
| Want to check if the server is running fine | Quick health check | Open `/api/health` in your browser—you should see `{"ok":true,"status":"healthy"}`. |
