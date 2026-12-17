# Production container for Corporate HR, Attendance & Payroll Management System
FROM node:22-bookworm-slim

WORKDIR /app

# Install Node dependencies first for optimal Docker layer caching
COPY package*.json ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

# Copy source code and build production frontend bundle
COPY . .
RUN npm run build

# Ensure persistent SQLite data directory exists
RUN mkdir -p /app/data

ENV NODE_ENV=production
ENV PORT=3000
ENV PAYROLL_DB_PATH=/app/data/payroll.db

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["npm", "start"]
