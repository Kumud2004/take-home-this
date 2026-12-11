# Local Setup & Free Deployment Guide

## Run Locally (Zero External Setup)

1. Install dependencies:
   ```bash
   npm install
   ```
2. Start both the Express API (`http://localhost:4000`) and Vite React client (`http://localhost:5173`):
   ```bash
   npm run dev
   ```
   On first startup, the server automatically creates the PostgreSQL schema (using local persisted PGlite under `data/pglite` when `DATABASE_URL` is unset) and seeds demo recruiters, interviewers, job openings, candidates, immutable timeline history, and stalled alerts.
3. Run the automated test suite:
   ```bash
   npm test
   ```
4. Build and run the combined production bundle locally:
   ```bash
   npm run build
   npm start
   ```
   Then open `http://localhost:4000`.

## Free Cloud Deployment (Render + Neon/Supabase Postgres)

1. Push this repository to a **public GitHub repository**.
2. Create a free PostgreSQL database on [Neon](https://neon.tech) or [Supabase](https://supabase.com) and copy its `DATABASE_URL` connection string.
3. On [Render](https://render.com), create a new **Web Service** connected to your GitHub repo (or use the included `render.yaml` Blueprint):
   - **Build Command:** `npm install && npm run build`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
   - **Environment Variables:**
     - `DATABASE_URL` = your Neon/Supabase Postgres connection string
     - `JWT_SECRET` = any strong random string
     - `COOKIE_SECURE` = `true`
     - `CORS_ORIGIN` = your live Render URL (e.g. `https://your-app.onrender.com`)
4. On first boot, the server runs `schema.sql` migrations and seeds the demo accounts and sample pipeline automatically.
5. Update `SUBMISSION.md` with your GitHub repository URL and live Render URL, commit, and submit!
