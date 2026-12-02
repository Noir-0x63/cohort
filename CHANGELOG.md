# Changelog

All notable changes to this project are documented in this file.
The project is early-stage and unaudited; see [SECURITY.md](SECURITY.md).

## v0.1.0 — Initial public release

First public snapshot of **Cohort — Collaborative Study Platform**.

### Platform

- End-to-end encrypted study rooms for small groups: ECDH P-256 identities generated
  in the browser, AES-256-GCM room content and per-epoch wrapped keys, including
  historical epochs for members who remain after a rotation.
- Yjs CRDT shared state: vector whiteboard with laser pointer and per-user cursors,
  PDF and Markdown viewer with annotations, collaborative Markdown notes with KaTeX,
  shared flashcards and a synchronized Pomodoro timer.
- Encrypted chat with text, stickers and images, replies, reactions, edits, deletion
  and paginated history (`scope=all|crdt|chat`).
- Peer-to-peer voice over a WebRTC mesh (Opus, DTLS-SRTP), with speaking indicators,
  device selection and optional TURN relay.
- Self-hosted Node.js server with SQLite in WAL mode and encrypted blob storage; no
  external services, telemetry or third-party frontend CDNs.

### Interface

- Carbon Monochrome design system: achromatic palette on carbon black, retained
  glassmorphism, and a global motion layer with `prefers-reduced-motion` support.
- Unified authentication, lobby and study-room layouts; centered modals and lightbox.

### Progressive Web App

- `manifest.webmanifest` with name, short name, standalone display, theme colors,
  maskable icons and an app shortcut.
- Versioned offline application shell (`sw.js`) that never intercepts `/api/*` or
  `/ws`.
- Production-only service worker registration, Apple mobile web app metadata,
  Open Graph and Twitter cards.
- Correct `Content-Type` and `Cache-Control` handling for `sw.js` and `.webmanifest`.

### Operations and documentation

- Docker Compose profile with Caddy (automatic TLS) and optional coturn, plus a
  reference systemd unit in `deploy/`.
- Formal English documentation: README, security policy, design system and this
  changelog. MIT license.
- Reference screenshots in `docs/ui/`.

### Local environment notes

- `better-sqlite3` pinned to `^13.2.0`: version 11.x does not compile against Node 26
  (V8 API changes).
- `allowScripts` block in `package.json` because npm 12 blocks postinstall scripts by
  default.
- Data migration v1 → v2 helper: `scripts/migrate-v1-to-v2.mjs` (idempotent).

### Predecessor

Cohort follows an earlier two-person audio prototype (Dueto) that is not part of this
repository.
