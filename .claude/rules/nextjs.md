---
paths:
  - "apps/web/**"
---

# Next.js (apps/web)

- App Router. Server Components by default; `'use client'` only for interactivity (seat selection, timer, stateful forms).
- Catalog data — `fetch` in Server Components; mutations — Server Actions or Route Handlers.
- Browser pages use Next.js and browser API calls use the same-origin gateway `/api/*` routes. Server Components and server-side actions call the gateway through its configured address. Before feature 008, local server-side code may call the existing Auth HTTP API directly. Internal service and gRPC addresses never reach the client bundle (no `NEXT_PUBLIC_`).
- Tokens only in httpOnly Secure SameSite cookies; never in localStorage/sessionStorage/client state.
- API types come from `@mega/contracts`; no hand-duplicated interfaces.
- Loading and error states: `loading.tsx`, `error.tsx`, `not-found.tsx`.
- Accessibility: semantic tags, labels for inputs, seats in the seat map are keyboard-accessible.
