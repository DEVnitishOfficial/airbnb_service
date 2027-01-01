# Staywise design system

The rules every screen and component follows, from the first page to the last.
The visual reference is the design board in this folder (`index.html`). When
the board and this file disagree, fix one of them before writing code.

## 1. Sources of truth

| What | Where | Rule |
|---|---|---|
| Tokens (colour, type, space, radius, shadow, motion) | `assets/tokens.css` | Change values here first. Then run `node Frontend/design/build-tokens.mjs` to refresh `tokens.json` for Figma. |
| Component look and states | `assets/ui.css` + `components.html` | Each CSS block becomes one React component with the same variants. |
| Screens | `screens-*.html` | Each frame lists the API endpoints it uses. |
| Figma | `tokens.json` (Tokens Studio) + the board pages (html.to.design) | Figma is a copy; the board and tokens are the source. |

**Never hard-code a colour, size or duration in the app.** Use a token. If no
token fits, add one here, with a reason, before using it.

## 2. Tokens in the app

The Tailwind theme reads the CSS variables, so a class like `bg-brand-600` or
`text-secondary` compiles to `var(--…)` and a re-brand is one file.

```css
/* app/globals.css (Tailwind v4) */
@import "tailwindcss";
@import "../design/assets/tokens.css";

@theme inline {
  --color-brand-600: var(--brand-600);      /* …every step of every scale */
  --color-surface: var(--bg-surface);
  --color-canvas: var(--bg-canvas);
  --color-primary: var(--text-primary);
  --color-secondary: var(--text-secondary);
  --color-muted: var(--text-muted);
  --radius-md: var(--radius-md);
  --shadow-md: var(--shadow-md);
  --font-display: var(--font-display);
  --font-sans: var(--font-sans);
}
```

Semantic roles (`--text-primary`, `--action-primary`, `--border-input`) are what
components use. Raw scale steps (`--brand-600`) appear only in the token file
and in rare illustrative spots.

## 3. Foundations (summary)

- **Colour:** brand "Lagoon" teal, accent "Sand", warm neutrals, four feedback
  colours. Text contrast is at least 4.5:1 and form outlines at least 3:1. The
  accent is decorative only (stars, premium badge), never text on white.
- **Type:** Fraunces for display and h1–h2; Inter for everything else; IBM Plex
  Sans Arabic for Arabic. Body 16 px, never below 14 px except captions (12 px).
  Numbers in prices and tables use tabular figures.
- **Space:** 4 px grid; only the `--space-*` steps. Inside components 4–16,
  between components 16–32, between sections 64–96.
- **Radius:** sm 6 (badges) · md 10 (buttons, inputs) · lg 16 (cards, modals) ·
  xl 24 (search bar, hero media) · full (chips, avatars).
- **Elevation:** xs resting · sm hover · md dropdowns and sticky bars · lg
  modals, toasts, search bar.
- **Layout:** 12 columns, 24 px gutters, 1280 px max. Breakpoints sm 640,
  md 768, lg 1024, xl 1280. Designed at 390 (mobile) and 1440 (desktop).
- **Motion:** 120 / 200 / 320 ms with the standard easing. All motion is off
  under `prefers-reduced-motion`.
- **Icons:** lucide-react, 1.75 stroke; 16 / 20 / 24 px.

## 4. Components

Built on Radix primitives (via shadcn/ui as a starting point, then restyled to
these tokens) for correct focus, keyboard and ARIA behaviour.

| Component | Variants / props | Must handle |
|---|---|---|
| `Button` | primary, secondary, ghost, ghost-inverse (on photos and dark surfaces), danger, link · sm/md/lg · icon-only | hover, pressed, focus ring, `loading` (keeps width, blocks double submit), disabled |
| `Input`, `Textarea`, `Select` | with label, hint, error, leading/trailing icon | error from API `details`, character counter, disabled |
| `Checkbox`, `Radio`, `Switch` | — | keyboard, 44 px hit area |
| `SearchBar` | full (home), compact (header), mobile sheet | destination, dates, guests; state in the URL |
| `DateRangePicker` | 1 or 2 months | past dates off, 30-night cap, locale week start, RTL |
| `GuestPicker` | adults, children, infants | min/max; sends the total as `totalGuests` |
| `Badge` | neutral, brand, success, warning, danger, premium | always a word, not colour alone |
| `Chip` | filter, removable | selected, focus |
| `Rating` | stars, score box | 0–5, "New" when there are no reviews |
| `Price` | nightly, total, strikethrough | minor units in, `Intl.NumberFormat` out |
| `HotelCard`, `RoomCard` | grid, list, map popup, selected, sold out | skeleton, image fallback |
| `Alert`, `Toast` | info, success, warning, danger | `role=status` / `alert`, dismiss, undo |
| `HoldTimer` | banner, ring | counts down to the expiry; announces at 5 and 1 minute |
| `ErrorReference` | — | shows the `X-Correlation-ID`, with a copy button |
| `Modal`, `Drawer` | — | focus trap, Esc to close, returns focus to the trigger |
| `Tabs`, `Stepper`, `Pagination` | — | pagination from the API `meta` |
| `Table` (admin) | sortable, with row actions | empty, loading, overflow on small screens |
| `Header`, `Footer`, `TabBar` (mobile) | signed in / out, checkout (minimal) | locale and currency switch |

## 5. Patterns

**Data fetching.** TanStack Query for all server data. Query keys mirror the
API path (`["hotels", "search", params]`). Reads retry twice with backoff;
writes never retry automatically. Search results prefetch the next page.
Server components fetch the first render where SEO matters (home, search,
hotel pages).

**Client state.** Zustand only for state that is not server data: the search
draft, locale and currency, UI toggles. The auth session is not in Zustand (see
Auth).

**Forms.** React Hook Form with Zod. The Zod schema copies the API's rules (the
same min and max lengths, enums and ranges), so the browser and the server
agree. On a 400, map `error.details` onto the fields.

**Errors.** Choose the treatment by `error.code`, never by the message text
(see `screens-states.html`). Every 5xx or network error shows the correlation
ID. The app sends its own `X-Correlation-ID` on each request, so a support
reference can be traced from the browser to every service.

**Auth.** The JWT from `/signin` is stored in an httpOnly, Secure,
SameSite=Lax cookie, set by a Next.js route handler. The browser's JavaScript
never sees it, and server components can call the gateway with it. On a 401,
clear the session, show "sign in again", and return to the page afterwards.
Redirect targets are same-site paths only.

**Money.** The API mixes two units: room prices are whole currency units with
up to two decimals (`310.50`), and `bookingAmount` is minor units (`31050`).
The API client converts every amount to integer minor units once, at the
boundary, so components only ever see minor units; format only with
`Intl.NumberFormat(locale, { style: "currency", currency })`. Never do
arithmetic on floats for money.

**Dates.** The API takes `YYYY-MM-DD` for stays. Show dates in the visitor's
locale. Check-in and check-out times are the hotel's local times, labelled as
such.

**Booking flow.**
1. `POST /booking` creates a PENDING booking and holds the rooms for 10 minutes.
2. Show the hold timer everywhere until the booking is confirmed.
3. `POST /booking/confirm/{key}` is safe to retry after a network error:
   nothing changes twice. A retry of a confirm that already succeeded answers
   400 "already finalized", which the app treats as confirmed.
4. A 409 on confirm means the hold expired: show the "hold ended" modal.

**Internationalisation.** next-intl with en-GB as the default; then en-US, de,
fr and ar. Logical CSS properties (`ms-4`, not `ml-4`) so RTL mirrors for free.
No text in images. Leave room for 30–40 % longer strings (German).

## 6. Accessibility checklist (every screen)

- [ ] All functions work with the keyboard; the focus order follows the visual order; focus is always visible.
- [ ] Text contrast is at least 4.5:1; form outlines and icons that carry meaning are at least 3:1.
- [ ] Touch targets are at least 44 × 44 px.
- [ ] Every input has a visible label; errors are linked with `aria-describedby`.
- [ ] Images have alt text (decorative images use `alt=""`); icon buttons have `aria-label`.
- [ ] Live changes (toasts, the hold timer, search result counts) are announced politely.
- [ ] The page works at 200 % zoom and at 320 px wide.
- [ ] Reduced motion is respected.
- [ ] axe and Lighthouse accessibility score 100 in CI.

## 7. Quality bar (definition of done for a screen)

- Matches its board frame at 390, 768, 1024 and 1440 px.
- Designs its loading, empty, error and success states.
- Core Web Vitals on a mid-range phone: LCP under 2.5 s, INP under 200 ms, CLS under 0.1.
- Typed end to end: API response types come from the OpenAPI spec (`openapi-typescript`).
- Unit tests (Vitest and Testing Library) for logic and components; a Playwright test for the flow it belongs to.
- No hard-coded strings (all go through i18n), colours or sizes.
