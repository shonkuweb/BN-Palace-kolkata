# BN Palace · Patra Group — Hotel Booking Website

A calm, five-star inspired direct hotel booking platform built for **BN Palace, Patra Group** (Kolkata Airport · Belghoria Expressway).

Includes:
- **Public Booking Website (`/`)** — editorial hero banner, glass availability bar, real-time room inventory, dynamic GST fare calculator, 3-step native `<dialog>` booking flow, WhatsApp confirmation handoff, printable booking pass, fullscreen gallery lightbox, and **My Stay** lookup/cancel portal.
- **Admin Console (`/admin`)** — live KPIs, reservation ledger & status controls, room/rate CRUD, guest review manager, hotel settings editor, and direct **Cloudflare R2** image uploads.
- **Synced Backend & Database** — Express API + embedded SQLite (`node:sqlite`, WAL mode) with atomic room inventory checks and server-side fare recalculation.
- **Cloudflare R2 Fast Media Delivery** — optimized WebP assets uploaded with `Cache-Control: public, max-age=31536000, immutable` and referenced via `server/r2-manifest.json`.
- **VPS Docker Ready** — single container (`node:22-alpine`), persistent `/data` volume, `/api/health` healthcheck.

---

## Local Development

```bash
cp .env.example .env
npm install
npm run build
npm start
```

Open:
- Booking website: `http://localhost:8080`
- Admin console: `http://localhost:8080/admin`

To sync updated local images in `public/images/` to Cloudflare R2:

```bash
npm run r2:sync
```

---

## VPS Deployment (Docker)

1. Clone the repository on your VPS:
   ```bash
   git clone https://github.com/shonkuweb/BN-Palace-kolkata.git
   cd BN-Palace-kolkata
   ```
2. Create your production `.env` file (never commit `.env` to Git):
   ```bash
   cp .env.example .env
   nano .env
   ```
   Fill in `SESSION_SECRET` (generate via `openssl rand -hex 32`), `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and your Cloudflare R2 credentials (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL`).
   Set `COOKIE_SECURE=true` once serving over HTTPS.
3. Build and launch:
   ```bash
   docker compose up -d --build
   ```
4. Check status & health:
   ```bash
   docker compose ps
   curl http://localhost:8080/api/health
   ```

### HTTPS Reverse Proxy Example (Caddy)

```caddyfile
bnpalacekolkata.com {
    reverse_proxy 127.0.0.1:8080
}
```

### Backups

All reservations, room settings, and reviews live inside the persistent Docker volume `bnpalace_data` (`/data/bnpalace.db`). Back it up periodically or run `sqlite3` backup snapshots.

---

## Project Structure

```
├── index.html            # Public booking site
├── admin.html            # Admin console (/admin)
├── src/
│   ├── styles.css        # Five-star editorial design system
│   ├── main.js           # Booking flow, live sync, lightbox, My Stay
│   ├── admin.css         # Admin console stylesheet
│   └── admin.js          # Admin CRUD, dashboard & R2 upload UI
├── server/
│   ├── index.js          # Express REST API & static host
│   ├── db.js             # Node SQLite schema, seed & inventory logic
│   ├── auth.js           # scrypt hashing & signed HttpOnly sessions
│   ├── r2.js             # Cloudflare R2 S3 upload helper + local fallback
│   └── r2-manifest.json  # Public R2 CDN URLs (no secrets)
├── scripts/
│   └── upload-r2.mjs     # Sync public/images/* to Cloudflare R2
├── public/images/        # Optimized WebP/JPG hotel photographs
├── Dockerfile
└── docker-compose.yml
```
