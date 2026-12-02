# Cohort

**A self-hosted, end-to-end encrypted collaborative study platform.**

Cohort gives small study groups one private workspace: a shared whiteboard, encrypted
documents and notes, flashcards, a synchronized Pomodoro timer, encrypted chat and
peer-to-peer voice. Rooms are end-to-end encrypted in the browser; the server stores
ciphertext and coordinates sessions.

> ## Project status: early stage, unaudited
>
> Cohort is an **early-stage project**. It has **not been audited** by an independent
> security firm or researcher, and it may contain bugs, incomplete behavior or
> security defects. It is suitable for experiments, small trusted groups and
> self-hosting labs. **Do not rely on it for sensitive, regulated or high-value
> material.** See [SECURITY.md](SECURITY.md).

![Cohort study room](docs/ui/room-whiteboard.png)

---

## Contents

- [Features](#features)
- [Architecture](#architecture)
- [Security model](#security-model)
- [Requirements](#requirements)
- [Local development](#local-development)
- [Production deployment](#production-deployment)
- [Progressive Web App](#progressive-web-app)
- [Configuration](#configuration)
- [Data and backups](#data-and-backups)
- [Documentation](#documentation)
- [Roadmap](#roadmap)
- [License](#license)

---

## Features

- **End-to-end encryption.** Identity keys are ECDH P-256 pairs generated in the
  browser with `crypto.subtle` and stored non-extractable in IndexedDB. Room content
  is encrypted with AES-256-GCM. Optional recovery bundles (`.studykey`) are protected
  with PBKDF2 + AES-GCM.
- **Key epochs.** Room keys can be rotated; previous epochs remain available to
  existing members so history stays readable after a rotation.
- **Unified study space.** Yjs CRDT state shared by all participants:
  - vector whiteboard with laser pointer and per-user cursors;
  - PDF and Markdown document viewer with per-page annotations;
  - collaborative Markdown notes with KaTeX;
  - shared flashcards;
  - synchronized Pomodoro timer.
- **Encrypted chat.** Text, stickers and images, with replies, reactions, edits and
  deletion, plus paginated history.
- **Peer-to-peer voice.** WebRTC mesh with Opus audio, DTLS-SRTP, speaking indicators,
  device selection and optional TURN relay.
- **Self-hosted.** A small Node.js server, SQLite in WAL mode, and static frontend
  assets. No external services, telemetry or third-party frontend CDNs.
- **Installable PWA.** Web app manifest, maskable icons, dark theme metadata and an
  offline application shell.

The interface copy is currently Spanish. English localization is on the roadmap.

## Architecture

```
Browser ──HTTPS/WSS──> Node.js server (native http + ws)
   │                        │
   │  WebCrypto E2EE        ├── SQLite (WAL): users, rooms, members, events
   │  Yjs CRDT              ├── Encrypted blob storage (uploads, avatars)
   │  WebRTC P2P audio      └── Session cookies (HMAC-signed tokens)
   │
   └──Caddy──> TLS termination (production compose profile)
```

- `server/` — authentication, room and event APIs, WebSocket hub, SQLite access.
- `src/` — React 18 + TypeScript client: crypto, CRDT sync, WebRTC, UI components.
- `src/styles/theme.css` — design tokens, glassmorphism and motion system.
- `public/` — PWA manifest, service worker and icons.

Events are appended per room. The CRDT stream is replayed on join; chat history is
paginated by scope (`crdt`, `chat` or `all`).

## Security model

| Layer | Mechanism |
|---|---|
| Identity | ECDH P-256 key pair, generated client-side, non-extractable |
| Room content | AES-256-GCM, key wrapped per member with ECDH |
| Rotation | Per-epoch wrapped keys; historical epochs retained for current members |
| Transport | TLS 1.3 via Caddy in production; WSS for signaling |
| Voice | WebRTC DTLS-SRTP |
| Passwords | `scrypt` with per-user salt |
| Sessions | HMAC-signed JWT in an `HttpOnly` cookie |
| Data at rest | SQLite + encrypted blobs; the server never holds plaintext room content |

**Limits and known gaps.** The server still sees account metadata, room membership,
timestamps and traffic patterns. There is no independent audit, no rate limiting, no
abuse tooling and no key transparency. Browser extensions or compromised endpoints can
read plaintext. Treat the threat model as *honest-but-curious server and network*,
not *compromised client*.

## Requirements

- Node.js 20 or newer (the project is tested on Node 22+; `better-sqlite3` must be
  able to build or fetch a prebuilt binary for your Node ABI).
- npm 10 or newer.
- A modern browser with WebCrypto, IndexedDB, WebRTC and `getUserMedia`.
- For cross-device use: HTTPS, because `getUserMedia` and secure-context APIs require it.

## Local development

```bash
npm install
npm run dev
```

- Frontend: <http://localhost:5173> (Vite, proxies `/api` and `/ws` to the server).
- Backend: <http://localhost:3000>.

Create `.env` from `.env.example` for the backend if you run the production build:

```bash
cp .env.example .env
```

## Production deployment

The included compose profile runs the application behind Caddy (automatic TLS) with an
optional coturn relay:

```bash
cp .env.example .env
# set DOMAIN, JWT_SECRET and (optionally) TURN_* values
docker compose up -d --build
```

Caddy obtains and renews certificates for `DOMAIN`. Open ports 80/443, and the TURN
port range if you enable coturn.

### Build and run without Docker

```bash
npm ci
npm run build          # dist/client + dist/server.mjs
NODE_ENV=production JWT_SECRET=... DATA_DIR=./data node dist/server.mjs
```

The server serves `dist/client` and the API on `PORT` (default `3000`). A reference
systemd unit is available at `deploy/cohort.service`; adjust paths and the
environment file for your deployment.

## Progressive Web App

Cohort ships PWA metadata so it can be installed from the browser:

- `public/manifest.webmanifest` — name, short name, standalone display, theme and
  background colors, maskable icons and an app shortcut.
- `public/sw.js` — versioned offline application shell. API (`/api/*`) and WebSocket
  (`/ws`) traffic is never intercepted.
- `src/main.tsx` — registers the service worker in production builds only.
- `index.html` — theme color, Apple mobile web app tags, Open Graph and Twitter cards.

Installation requires a secure origin (HTTPS, or `localhost` during development).

## Configuration

| Variable | Purpose | Default |
|---|---|---|
| `PORT` | HTTP port | `3000` |
| `DATA_DIR` | SQLite database and encrypted blobs | `./data` |
| `JWT_SECRET` | HMAC secret for session tokens | none (required in production) |
| `DOMAIN` | Public hostname used by Caddy and coturn | `study.example.com` |
| `TURN_URL` / `TURN_USER` / `TURN_PASS` | Optional TURN relay credentials | empty |

## Data and backups

All persistent state lives in `DATA_DIR`: `study.db` (SQLite, WAL mode) and `blobs/`.
Back up that directory while the service is stopped, or use the SQLite backup API.
Losing room keys on every device means losing access to the corresponding content;
recovery bundles exist for that reason.

## Documentation

- [Design system](docs/design-system.md) — palette, glassmorphism, motion, accessibility.
- [Security policy](SECURITY.md) — reporting and audit status.
- [Changelog](CHANGELOG.md).

## Roadmap

- Independent security review.
- English UI localization and i18n framework.
- Rate limiting, abuse controls and audit logging.
- Multi-node deployments and object storage for blobs.
- End-to-end tests for multi-peer voice and CRDT convergence.

## License

MIT — see [LICENSE](LICENSE).
