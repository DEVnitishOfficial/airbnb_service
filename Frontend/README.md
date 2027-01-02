# Frontend (Staywise web app)

The guest web app for the platform, built with Next.js against the design in
`design/`.

**Status: payments.** Working today:

- The home page, hotel search with a rating filter and paging, and the hotel
  page (photos, amenities, rooms with live availability for chosen dates,
  reviews).
- Sign-up, sign-in and sign-out.
- Booking: Reserve holds the rooms for 10 minutes, and checkout shows the hold
  counting down. With Stripe set up, guests pay by card (Stripe's Payment
  Element, 3-D Secure included) and the payment confirms the booking; without
  it, confirming books the stay and guests pay at the property.
- Trips: upcoming, past, and cancelled or expired bookings. Each has a page to
  finish a hold or cancel, free until the check-in day; a paid stay is refunded
  to the card.

Reviews from trips and the admin screens come next; see
[Backend gaps](#backend-gaps).

## Card payments (Stripe test mode)

Off by default. To turn them on, add to the root `.env` (see `.env.example`):

```sh
STRIPE_SECRET_KEY=sk_test_...       # BookingService
STRIPE_PUBLISHABLE_KEY=pk_test_...  # the web app, handed to Stripe.js at runtime
STRIPE_WEBHOOK_SECRET=whsec_...     # from the Stripe CLI, below
```

Forward Stripe's events to the gateway while testing, and copy the `whsec_...`
it prints:

```sh
stripe listen --forward-to localhost:3000/bookingService/api/v1/payments/stripe/webhook
```

Then `docker compose up -d booking-service web`. Pay with `4242 4242 4242 4242`,
any future date and any CVC; `4000 0025 0000 3155` asks for 3-D Secure. Live
keys are refused: this is a demo and never takes real money.

How it holds together:

- One PaymentIntent per booking, created with a Stripe idempotency key, so a
  retry, a declined card or a second tab never charges twice.
- The booking is confirmed when Stripe says the payment succeeded: by the
  webhook, or by a check when the guest comes back from paying, whichever is
  first. Both are conditional updates, so it is confirmed and mailed once.
- A hold with a payment in progress is expired only after its PaymentIntent is
  cancelled (5 minutes' grace for a 3-D Secure check). If Stripe says it already
  succeeded, the booking is confirmed instead.
- Money never stays with a booking that isn't going ahead: cancelling refunds
  the card, and a payment that lands on a cancelled or expired booking is
  refunded. A refund that fails is retried by the cleanup job.

## Run it

With the whole stack (from the repo root; the app is the `web` service):

```sh
docker compose up -d --build
# open http://localhost:3100
```

On its own, against a gateway that is already running:

```sh
cd Frontend
npm ci
GATEWAY_URL=http://localhost:3000 npm run dev   # http://localhost:3100
```

| Script | What it does |
|---|---|
| `npm run dev` | Dev server on port 3100 |
| `npm run build` / `npm start` | Production build (standalone output) and server |
| `npm run lint` | ESLint (Next.js rules) |
| `npm run typecheck` | Generates route types, then `tsc --noEmit` |
| `npm test` | Vitest and Testing Library |
| `npm run format` | Prettier |

| Setting | Default | Meaning |
|---|---|---|
| `GATEWAY_URL` | `http://localhost:3000` | Where the API gateway is; read on the server only |

## How it works

**The browser never holds the token.** The app is a backend-for-frontend:

- Server components call the gateway directly while they render.
- The browser calls only the app's own route handlers under `app/api/`. They
  call the gateway for it.
- Signing in stores the gateway's JWT in an httpOnly, SameSite=Lax cookie
  (`sw_session`). Secure is set in production. The cookie expires with the
  token.
- Script on the page can't read the token, so a cross-site-scripting bug can't
  steal a session.
- Route handlers that change state check `Sec-Fetch-Site` (or `Origin`). Another
  site can't sign a visitor in or out, so login CSRF is blocked.

**Visitors keep their own rate limits.** Every gateway call forwards the
visitor's address in `X-Forwarded-For`. The gateway trusts that header only
from the web app's network (`WEB_SUBNET`, the default `TRUSTED_PROXIES` in
compose). In production the app must sit behind a proxy that sets the header.

**Anyone can browse.** The gateway serves hotel, room and review reads to guests.
If a token is sent, it is still checked, so a bad token gets 401, not a
silently anonymous answer.

**Rendering.** Cache Components and Partial Prerendering are on:

- Each page's shell is prerendered.
- Anything that reads cookies, search parameters or live data streams in
  inside `<Suspense>`, with a skeleton in its place until then.

**At the API boundary:**

- Every gateway response is validated with Zod (`lib/api/schemas.ts`). A
  changed API fails loudly (502) instead of rendering `undefined`.
- Errors use the gateway's envelope and codes (`lib/api/errors.ts`). The UI
  shows `Retry-After` countdowns and a support reference.

**Design tokens.** `app/globals.css` imports `design/assets/tokens.css` and
maps it onto Tailwind v4's theme with `@theme inline reference`:

- Tailwind's default palette and scales are removed, so a utility class can
  only use a design token.
- `reference` keeps Tailwind from emitting variables that point at themselves.

**Formatting.** Money is handled in minor units and formatted with `Intl` (GBP,
en-GB for now). Stay dates are UTC calendar days, so a night never shifts with
the visitor's time zone.

| Folder | What is in it |
|---|---|
| `app/` | Routes: pages, `api/` route handlers, layout, error and not-found pages |
| `components/` | UI primitives (`ui/`), hotel and auth components, header, footer, search bar |
| `lib/` | Gateway client and schemas, session cookie, dates, money, redirects |
| `stores/` | Zustand store for the search draft (kept for the browser tab) |
| `design/` | The design board and tokens (below) |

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

## Still to add

| Concern | Plan |
|---|---|
| Booking and payment | Stripe Elements; card data never touches our servers (PCI SAQ A) |
| i18n | next-intl: en-GB first, then en-US, de, fr and ar (right to left) |
| Maps | MapLibre GL |
| API types | openapi-typescript from the gateway's `/openapi.yaml`, next to the Zod schemas |
| Testing | Playwright end-to-end runs with axe accessibility checks |

## Backend gaps

Screens in the design that need API work first:

| Needed for | Gap |
|---|---|
| Password reset | Request and reset endpoints, plus a reset email template |
| Hotel photos | Upload (a media service with S3 or R2 storage); today only https URLs can be set |
| Preferences | Save language and currency to the account |
| Guest details | The lead guest's name, a phone number and requests for the hotel have nowhere to be stored, so checkout doesn't ask for them |
| Cancellation mail | Cancelling (and its refund) sends no email; NotificationService needs a template for it |
| Payment history | One payment per booking; partial refunds, receipts and Stripe's refund-failed events aren't handled |
| Cancellation rules | Every stay cancels free until its check-in day (00:00 UTC); hotels can't set their own policy |
| Search results | Hotel search returns no city, photo or from-price, so result cards show the address and a placeholder image |
| Currency | Hotels and rooms have no currency; prices are shown in GBP |
| Reviews | Reviews have no id or date, so the list can't be sorted by date or linked |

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
