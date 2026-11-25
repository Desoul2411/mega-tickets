---
paths:
  - "apps/web/**"
---

# Next.js (apps/web)

- App Router. Server Components by default; `'use client'` only for interactivity (seat selection, timer, stateful forms).
- Catalog data — `fetch` in Server Components; mutations — Server Actions or Route Handlers.
- The browser talks only to web; web talks to the gateway on the server (before feature 003 — directly to services via env URLs). Internal URLs never reach the client bundle (no `NEXT_PUBLIC_`).
- Tokens only in httpOnly Secure SameSite cookies; never in localStorage/sessionStorage/client state.
- API types come from `@mega/contracts`; no hand-duplicated interfaces.
- Loading and error states: `loading.tsx`, `error.tsx`, `not-found.tsx`.
- Accessibility: semantic tags, labels for inputs, seats in the seat map are keyboard-accessible.
