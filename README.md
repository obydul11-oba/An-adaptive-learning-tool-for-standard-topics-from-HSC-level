# AI-Powered Bengali HSC Adaptive Learning Platform

An adaptive learning platform for **NCTB HSC** subjects (**Physics** and **Chemistry**) in Bengali.

Upload a textbook chapter PDF and the system will:

- extract and normalize Bengali/English text, with OCR fallback for scanned pages;
- build a prerequisite-aware topic graph;
- classify topics into positive practice tiers (`CORE`, `STANDARD`, `ADVANCED`);
- generate verified MCQ, CQ and numerical practice questions with step-by-step Bengali solutions;
- track student mastery.

---

## Table of Contents

- [Tech Stack & Architecture](#tech-stack--architecture)
- [Prerequisites](#prerequisites)
- [Quick Start](#quick-start)
- [Local Setup & Installation](#local-setup--installation)
- [Running the Project Locally](#running-the-project-locally)
- [Running with Docker Compose (Optional)](#running-with-docker-compose-optional)
- [Useful Backend Scripts](#useful-backend-scripts)
- [Stopping the Project](#stopping-the-project)
- [Folder Structure](#folder-structure)
- [Deployment Overview (Vercel + Render)](#deployment-overview-vercel--render)

---

## Tech Stack & Architecture

### Backend (`backend/`)

- **Runtime:** Node.js (20+), TypeScript (ESM), Express
- **Database:** MongoDB + Mongoose (replica set required for transactions)
- **Security & validation:** JWT + Argon2id, Zod
- **Document processing:** MuPDF, Sharp, Tesseract.js / Tesseract OCR (`ben+eng`)
- **Math & chemistry:** Math.js, custom `BigInt` rational chemical equation balancer
- **AI:** Google Gemini API
- **Strict 3-layer modular monolith:**
  `routes / middlewares / controllers` → `services / agents / orchestration / subjects` → `repositories / models`
- **Two-process design:** API server (`src/server.ts`) and background pipeline worker (`src/worker.ts`), plus a combined runner (`src/startAll.ts`)

### Frontend (`frontend/`)

- Zero-build HTML5 + modular CSS + vanilla JavaScript (ES Modules)
- Same 3-layer separation: `js/api/` ← `js/services/` ← `js/ui/` + `js/pages/`

---

## Prerequisites

| Requirement | Details |
| :--- | :--- |
| **Node.js** | v20+ (LTS v22 recommended) and `npm` |
| **MongoDB** | **MongoDB Atlas**, or local Docker MongoDB running as replica set `rs0` (required for multi-document transactions) |
| **Static file server** | Python 3 (`python3 -m http.server`) or any server such as `npx serve`, to serve `frontend/` locally |
| **Google Gemini API key** | `GEMINI_API_KEY`, used for the AI understanding, generation and verification stages |
| **Tesseract OCR** *(optional, for scanned PDFs locally)* | With the `ben` and `eng` language packs (`tesseract-ocr`, `tesseract-ocr-ben`, `tesseract-ocr-eng`). Already installed in `backend/Dockerfile` |

---

## Quick Start

```bash
git clone <your-repository-url>
cd "<repository-folder-name>/backend"
npm install
cp .env.example .env        # then edit .env (see below)
npm run build && npm run preflight
npm run dev                 # API + worker on http://localhost:8000
```

In a second terminal, from the project root:

```bash
python3 -m http.server 3000 -d frontend
```

Open **http://localhost:3000**.

---

## Local Setup & Installation

### 1. Clone the repository

```bash
git clone <your-repository-url>
cd "<repository-folder-name>"
```

### 2. Install backend dependencies

```bash
cd backend
npm install
```

### 3. Configure environment variables

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Open `backend/.env` and set at least the following:

| Variable | Description |
| :--- | :--- |
| `MONGO_URI` | Your MongoDB Atlas connection string, including the database name (for example `/bengali_learning?retryWrites=true&w=majority`), or a local replica-set URI |
| `JWT_ACCESS_SECRET` | Random string of at least 32 characters (required in `production`) |
| `JWT_REFRESH_SECRET` | A separate random string of at least 32 characters |
| `GEMINI_API_KEY` | Your Google Gemini API key. *If left empty, PDF extraction still runs, but the AI stages are skipped.* |

### 4. Verify the environment and build (preflight check)

```bash
npm run build
npm run preflight
```

---

## Running the Project Locally

Open **two terminals** from the project root.

**Terminal 1: start the backend (API + background worker on port `8000`)**

```bash
cd backend
npm run dev
```

**Terminal 2: start the frontend (port `3000`)**

```bash
python3 -m http.server 3000 -d frontend
```

> If you are already inside the `frontend/` folder, run `python3 -m http.server 3000` without `-d frontend`.

Then open:

- **App:** http://localhost:3000
- **API health check:** http://localhost:8000/api/v1/healthz

---

## Running with Docker Compose (Optional)

The Compose setup includes MongoDB 7 (`rs0`), the API, the worker (with `tesseract-ocr-ben` and `tesseract-ocr-eng`) and Caddy.

```bash
cd backend
cp .env.example .env
# Edit .env with strong JWT secrets and your GEMINI_API_KEY
docker compose up -d --build
```

Run the post-startup checks and create an admin user:

```bash
docker compose exec api npm run preflight
docker compose exec api npm run seed:admin -- --email admin@example.com --password "YourStrongPassword1!"
```

---

## Useful Backend Scripts

Run these from `backend/`.

| Command | Description |
| :--- | :--- |
| `npm run dev` | Run the API and worker together in watch mode |
| `npm run dev:api` / `npm run dev:worker` | Run the API or the worker individually in watch mode |
| `npm run build` | Compile TypeScript and copy prompts/JSON assets to `dist/` |
| `npm start` | Run the compiled combined API + worker (`dist/src/startAll.js`) |
| `npm run seed:subjects` | Seed the default NCTB HSC subjects (`physics`, `chemistry`) |
| `npm run seed:admin` | Create or promote an `ADMIN` user |
| `npm run preflight` | Verify storage, the `dist/` bundle, Tesseract, the Gemini key and MongoDB |
| `npm run purge:docs` | Hard-delete expired soft-deleted documents and files |
| `npm run cli:pipeline -- <pdf> --subject physics` | Run the full pipeline on a local PDF from the command line |
| `npm run typecheck` | Run the TypeScript type checker |
| `npm run lint` | Run ESLint across `src`, `tests` and `scripts` |
| `npm test` | Run the Vitest unit and integration suite (in-memory MongoDB + FakeLLM) |

---

## Stopping the Project

- Press **`Ctrl + C`** in both the backend and frontend terminals.
- If you are using Docker Compose:

  ```bash
  cd backend && docker compose down
  ```

---

## Folder Structure

```text
├── backend/
│   ├── src/
│   │   ├── routes/, middlewares/, controllers/   # Layer 1: HTTP & validation
│   │   ├── services/, agents/, orchestration/    # Layer 2: business logic & AI pipeline
│   │   ├── repositories/, models/                # Layer 3: MongoDB / Mongoose persistence
│   │   ├── subjects/                             # Subject plug-ins (physics, chemistry, _template)
│   │   ├── prompts/                              # Versioned Nunjucks prompt templates
│   │   └── server.ts, worker.ts, startAll.ts     # Entrypoints
│   ├── scripts/                                  # CLI utilities (seed, preflight, purge, devAll)
│   ├── tests/                                    # Unit & integration tests
│   └── Dockerfile & docker-compose.yml
├── frontend/
│   ├── index.html                                # Login & registration
│   ├── pages/                                    # dashboard, chapter, topic, progress, admin
│   ├── css/                                      # Modular design tokens & styles
│   └── js/                                       # config/, api/, services/, ui/, pages/
└── render.yaml                                   # Render Blueprint for backend deployment
```

---

## Deployment Overview (Vercel + Render)

### Backend: Render (`render.yaml`)

- Deploy as a Docker Web Service with `rootDir: backend` and `dockerCommand: node dist/src/startAll.js`.
- Health check path: `/api/v1/healthz`.
- Set `MONGO_URI` and `GEMINI_API_KEY`.
- In MongoDB Atlas, allow `0.0.0.0/0` under Network Access.

### Frontend: Vercel (`frontend/vercel.json`)

- Set **Root Directory** to `frontend`, **Framework Preset** to `Other`, and **Output Directory** to `.`.
- Make sure `PROD_API_BASE_URL` in `frontend/js/config/app.config.js` matches your Render service URL.
