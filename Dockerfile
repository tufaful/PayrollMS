# ==============================================================================
# Multi-Stage Production Dockerfile for Corporate HR, Attendance & Payroll MS
# Stage 1: Build static frontend assets and compile bundle
# Stage 2: Minimal hardened production runtime with unprivileged user & persistent volume
# ==============================================================================

# ------------------------------------------------------------------------------
# Stage 1: Builder
# ------------------------------------------------------------------------------
FROM node:22-bookworm-slim AS builder

WORKDIR /app

# Install all dependencies (including devDependencies required for vite & typescript)
COPY package*.json ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

# Copy source tree and compile production frontend bundle
COPY . .
RUN npm run build

# ------------------------------------------------------------------------------
# Stage 2: Production Runner
# ------------------------------------------------------------------------------
FROM node:22-bookworm-slim AS runner

WORKDIR /app

# Install only production dependencies for smaller image footprint & reduced attack surface
COPY package*.json ./
RUN if [ -f package-lock.json ]; then \
      npm ci --omit=dev --ignore-scripts; \
    else \
      npm install --omit=dev --ignore-scripts; \
    fi && \
    npm cache clean --force

# Copy pre-built frontend distribution from builder
COPY --from=builder /app/dist ./dist

# Copy server application, server-side routes, and shared TypeScript engine models
COPY --from=builder /app/server ./server
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/src/shared ./src/shared
COPY --from=builder /app/src/types ./src/types
COPY --from=builder /app/tsconfig.json ./tsconfig.json

# Create dedicated persistent storage directory for SQLite database with node ownership
RUN mkdir -p /app/data && chown -R node:node /app

# Declare persistent volume so SQLite data is preserved across container rebuilds
VOLUME ["/app/data"]

# Standard production environment variables
ENV NODE_ENV=production
ENV PORT=3000
ENV PAYROLL_DB_PATH=/app/data/payroll.db

# Switch to non-root unprivileged node user
USER node

# Expose internal service port
EXPOSE 3000

# Container healthcheck testing /api/health endpoint
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# Start Express & static asset production server
CMD ["npm", "start"]
