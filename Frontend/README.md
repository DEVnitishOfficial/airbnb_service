# Frontend (Staywise web app)

The guest and admin web app for the platform. **Status: design for review.**
There is no app code yet: the design comes first, and the app is built against
it once it is approved.

## Design

Open `design/index.html` in a browser, or serve the folder so the navigation
works everywhere:

```sh
npx serve Frontend/design
```

| File | What it is |
|---|---|
| `design/index.html` … `screens-mobile.html` | The design board: foundations, components, and every screen with its states |
| `design/DESIGN_SYSTEM.md` | The rules the app follows: tokens, components, patterns, accessibility, quality bar |
| `design/assets/tokens.css` | Design tokens: the single source of truth for colour, type, space and motion |
| `design/tokens.json` | The same tokens for Figma (Tokens Studio); regenerate with `node Frontend/design/build-tokens.mjs` |

**Into Figma:**
1. Load `tokens.json` with the Tokens Studio plugin; the tokens become variables.
2. Import each served board page with the html.to.design plugin; the screens become editable frames.

"Staywise" is a placeholder brand. The name, logo mark and colours live in the
token file, so a client's brand replaces them without a redesign.

## Planned stack

| Concern | Choice | Why |
|---|---|---|
| Framework | Next.js (App Router) and TypeScript | Server rendering for SEO on the hotel and search pages; one codebase for guests and admins |
| Styling | Tailwind CSS v4, themed from `tokens.css` | Utility classes that can only use design tokens |
| Components | Radix primitives (via shadcn/ui), restyled | Accessible focus, keyboard and ARIA behaviour out of the box |
| Server data | TanStack Query | Caching, retries, prefetching, optimistic updates |
| Client state | Zustand | The search draft, locale and currency, UI state |
| Forms | React Hook Form and Zod | The same validation rules as the API |
| API types | openapi-typescript, from the gateway's `/openapi.yaml` | The compiler catches drift from the API |
| i18n | next-intl | en-GB first; then en-US, de, fr and ar (RTL) |
| Maps | MapLibre GL | Open source, no per-load fees |
| Payments | Stripe Elements | Card data never touches our servers (PCI SAQ A) |
| Testing | Vitest, Testing Library, Playwright, axe | Unit, component, end-to-end and accessibility tests |

The app will be a sixth service in `docker-compose.yml`. It talks only to the
gateway, and keeps the JWT in an httpOnly cookie.

## Backend gaps

Screens in the design that need API work first:

| Needed for | Gap |
|---|---|
| Payment | A payment service (Stripe PaymentIntent and a webhook that confirms the booking) |
| My trips | List a guest's own bookings (`GET /bookings?mine`), and read one booking |
| Trip actions | Cancel a booking, and release a PENDING hold early |
| Hold timer | The create-booking response should include `expiresAt` (today it returns only `bookingId` and `idempotencyKey`) |
| Confirm retry | A repeated confirm answers 400 "already finalized"; returning the confirmed booking (200) would be simpler for clients |
| Password reset | Request and reset endpoints, plus a reset email template |
| Hotel photos | Upload (a media service with S3 or R2 storage); today only https URLs can be set |
| Preferences | Save language and currency to the account |

Bugs found while running the Postman collection against the stack, now fixed:

1. **The gateway dropped slow requests without answering.** Every proxied call
   now has an 8 s deadline, under the server's write timeout, so a slow service
   gets a 504 (`UNAVAILABLE`) in the usual envelope instead of a closed
   connection. The service may still finish the work, so on a 504 from a write
   the UI must re-read (for example, list the guest's bookings) rather than
   assume it failed.
2. **Reviews of a hotel with no reviews answered 500.** ReviewService no longer
   asks for usernames when there are no reviews, splits large lookups into
   batches of 100 (the gateway's limit), and answers `[]` rather than `null`.
3. **A duplicate role name answered 500.** Create and rename now answer 409. A
   missing role answers 404 on read, update and delete, and an update with
   unchanged values no longer fails.
4. **The create-role response was a user-role object.** Create answers 201 with
   the stored role: `roleId`, `roleName`, `description`, `createdAt`,
   `updatedAt`.

Still open: create-booking has no client-sent idempotency key, so after a 504
the client can't safely retry the same request; it has to look the booking up.
