# Installation & Deployment Guide

Complete step-by-step instructions for setting up **Corporate HR, Attendance & Payroll Management System** locally, on a Linux/Ubuntu VPS server, or inside Docker containers.

## Table of Contents

- [System Prerequisites](#system-prerequisites)
- [1. Local Installation (Development & Production)](#1-local-installation-development--production)
- [2. Linux / Ubuntu VPS Deployment (PM2 + Nginx + SSL)](#2-linux--ubuntu-vps-deployment-pm2--nginx--ssl)
- [3. Docker Deployment](#3-docker-deployment)
- [4. Data Storage, Backups & Upgrading](#4-data-storage-backups--upgrading)
- [5. Troubleshooting](#5-troubleshooting)

---

## System Prerequisites

- **Node.js `v22.13.0` or higher** *(Node 22 LTS — required for unflagged built-in `node:sqlite`)*
- **npm** (`v9` or higher)
- **Git**

> [!NOTE]
> Always run `npm install` **without** `--omit=dev` (and before setting `NODE_ENV=production`), because `npm start` executes `tsx server.ts`.

---

## 1. Local Installation (Development & Production)

### Clone the Repository
```bash
git clone https://github.com/your-username/corporate-hr-payroll-system.git
cd corporate-hr-payroll-system
```

### Install Dependencies
```bash
npm install
```

### Run in Development Mode
```bash
npm run dev
```
- Starts the Express API server with Vite middleware on **`http://localhost:3000`**.
- Automatically creates `data/payroll.db` and seeds initial master lists on first launch.

### Type-Check, Build & Run Locally in Production Mode
```bash
npm run lint
npm run build
NODE_ENV=production npm start
```
- `npm run lint` runs `tsc --noEmit` to validate TypeScript types.
- `npm run build` compiles the React frontend into `dist/`.
- `NODE_ENV=production npm start` configures Express to serve the compiled static bundle from `dist/` on port `3000`.

---

## 2. Linux / Ubuntu VPS Deployment (PM2 + Nginx + SSL)

Follow these steps to host the application permanently on an Ubuntu/Debian server behind a custom domain with HTTPS.

### Step 1: Install Node.js 22 LTS & Git
```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs git
node -v   # Confirm v22.13.0 or higher
```

### Step 2: Clone, Install & Build
```bash
git clone https://github.com/your-username/corporate-hr-payroll-system.git
cd corporate-hr-payroll-system
npm install
npm run lint
npm run build
```

### Step 3: Run Persistently with PM2
```bash
sudo npm install -g pm2
NODE_ENV=production pm2 start npm --name "hr-payroll" --update-env -- start
pm2 save
pm2 startup
```
Run the exact `sudo env PATH=...` command printed by `pm2 startup` so the service auto-starts on server reboot.

Useful PM2 commands:
```bash
pm2 status
pm2 logs hr-payroll
pm2 restart hr-payroll
```

### Step 4: Configure Nginx Reverse Proxy & HTTPS
Create `/etc/nginx/sites-available/hr-payroll`:
```nginx
server {
    listen 80;
    server_name yourdomain.com;

    # Allows company logo, employee photo, and JSON backup restore uploads
    client_max_body_size 15M;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}
```

Enable the site, reload Nginx, and enable free Let's Encrypt SSL:
```bash
sudo ln -s /etc/nginx/sites-available/hr-payroll /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot --nginx -d yourdomain.com
```

---

## 3. Docker Deployment

The repository does not bundle a pre-created Dockerfile. Add the following `Dockerfile` and `docker-compose.yml` in the root directory to run the app inside Docker with persistent SQLite storage.

### `Dockerfile`
```dockerfile
FROM node:22-slim

WORKDIR /app

COPY package.json ./
RUN npm install

COPY . .
RUN npm run build

ENV NODE_ENV=production
EXPOSE 3000

CMD ["npm", "start"]
```

### `docker-compose.yml`
```yaml
services:
  payroll-app:
    build: .
    ports:
      - "3000:3000"
    volumes:
      - payroll_data:/app/data
    restart: unless-stopped

volumes:
  payroll_data:
```

### Build & Start the Container
```bash
docker compose up -d --build
```
Access the app at **`http://localhost:3000`**. All database records persist inside the `payroll_data` Docker volume (`/app/data/payroll.db`).

---

## 4. Data Storage, Backups & Upgrading

- **Database File**: All records are stored in `data/payroll.db` (SQLite with WAL mode).
- **Recommended Backup**: Before upgrading or resetting data, download a full JSON backup from **Data Backup & Restore** in the web interface (or copy `data/payroll.db` while the server is stopped).
- **Zero-Downtime Upgrade Steps (VPS)**:
  ```bash
  git pull origin main
  npm install
  npm run build
  pm2 restart hr-payroll
  ```

---

## 5. Troubleshooting

| Issue | Cause & Resolution |
| :--- | :--- |
| `Cannot find package 'node:sqlite'` or experimental flag error | Node.js version is below `v22.13.0`. Upgrade to Node 22 LTS (`node -v`). |
| `tsx: not found` on `npm start` | Dependencies were installed with `--omit=dev` or `NODE_ENV=production` set before `npm install`. Re-run `NODE_ENV=development npm install`. |
| `413 Request Entity Too Large` in Nginx | Missing `client_max_body_size 15M;` in Nginx server block when uploading JSON backups or photos. |
| Port `3000` already in use | Stop conflicting process (`lsof -i :3000`) or terminate duplicate PM2 processes. |
