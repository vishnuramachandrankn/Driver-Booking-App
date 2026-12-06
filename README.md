# Driver Booking — MVP

On-demand drivers for the customer's **own car**, booked by the hour. Bangalore only.

Live: **https://driverbooking-weshnu.dhilber.in**

| App | Who | Live path | Dev URL |
|---|---|---|---|
| `apps/customer` | Car owners (PWA) | `/` | http://localhost:5173 |
| `apps/driver` | Driver partners (PWA) | `/driver/` | http://localhost:5174 |
| `apps/admin` | Ops team dashboard | `/ops/` | http://localhost:5175 |
| `apps/api` | Node API + live updates | `/api/` | http://localhost:4000 |

In production the API serves all three built apps from one address and port.

## MVP scope

- **One city:** Bangalore. Pickups more than 35 km from the centre are refused (`packages/shared/src/constants.ts`).
- **Hourly trips only.** The base fare covers the first N hours. After that, each started 30 minutes is charged, plus a flat night charge. Ops can change all of these in the dashboard.
- **Payment after the trip: cash or online.** Cash: the driver collects it and taps "cash collected", and the platform commission goes onto that driver's balance as money they owe. Online (Razorpay, only when keys are set): the customer taps "Pay online", and the driver's earning goes onto the balance as money we owe them. The balance nets the two; ops record "Record payment" (driver paid us) or "Record payout" (we paid the driver).
- **Start-trip OTP.** The customer sees a 4-digit code once a driver is assigned. The driver must enter it to start the trip.
- **Login:** "Continue with Google" or phone number + 6-digit OTP for customers and drivers (Google users then add a mobile number); phone only for admins. Admins must be listed in `ADMIN_PHONES`. No SMS provider is connected yet (see below).

### Booking flow

```
searching ──driver accepts / ops assigns──▶ assigned ──▶ arrived ──OTP──▶ in_progress ──▶ completed ──▶ cash collected
    └───────────── cancelled (by customer before the trip starts, or by ops at any time) ─────────────┘
```

When a customer books, approved drivers who are online and within 10 km see the request, but only if they can drive that gearbox (manual/automatic). The first driver to accept gets it. If nobody accepts within 90 seconds, or nobody is nearby, the booking is flagged **"Assign manually"** on the ops dashboard. Ops can assign any free approved driver, reassign, or cancel. Every step is written to `booking_events` as an audit trail.

## Run locally

Requires **Node 22.13+**. The API uses Node's built-in `node:sqlite`, so there are no native modules to compile.

```powershell
npm.cmd install
copy apps\api\.env.example apps\api\.env   # first time only
npm.cmd run dev                              # API + all three apps
```

(`npm.cmd` because Windows PowerShell may block `npm`'s script wrapper.)

Try the whole flow on one machine:

1. **Driver app (5174):** log in with any 10-digit mobile number. In development mode the OTP is shown on screen and printed in the API log. Fill in your profile.
2. **Ops app (5175):** log in as `9999999999` (from `ADMIN_PHONES` in `apps/api/.env`). Go to Drivers and approve the driver.
3. **Driver app:** tap Go online. Under "Location not working?", pick an area such as Indiranagar.
4. **Customer app (5173):** log in with a *different* number, add a car, pick the same area and book.
5. **Driver app:** accept the request → I have arrived → enter the customer's OTP → End trip → I have collected the cash.

Other commands: `npm test` (fare rules), `npm run typecheck`, `npm run build`.
To reset local data, stop the server and delete `apps/api/data/`.

## Layout

```
packages/shared   City constants, types, fare calculation (used by API and apps)
packages/web      Shared web code: API client, live-update hook, login screen, styles
apps/api/src
  migrations.ts   Database schema (append new migrations, never edit old ones)
  bookings.ts     Booking views, matching, assignment
  routes/         auth, customer, driver, admin endpoints
  static.ts       Serves the built apps at /, /driver/, /ops/ in production
deploy/           systemd user service for the server
```

## Deployment

Runs on the shared course server as app `driverbooking` (port 3702, https://driverbooking-weshnu.dhilber.in). Server details, rules and the update steps are in [CLAUDE.md](CLAUDE.md).

## Before a public launch

- **SMS for login codes.** `deliverOtp` in `apps/api/src/auth.ts` only logs the code. Connect an SMS provider such as MSG91; Indian SMS also needs DLT template registration. Then set `OTP_DEV_ECHO=false`. Until then, with `OTP_DEV_ECHO=true` customer and driver codes are shown on screen, which means **anyone can log in as any phone number**: fine for testing, not for real customers. Admin codes are never shown on screen in production; read them from the server log (see CLAUDE.md).
- **Driver vetting.** The app only records the licence number. Check documents in person and do a background check before approving a driver.
- **Driver alerts when the app is closed.** A PWA can't share location or ring loudly in the background (especially on iOS). Drivers must keep the app open while online. Ops should call a driver for anything flagged "Assign manually". This is the main reason to move the driver app to native first.
- Terms of service, privacy policy, and a damage/insurance policy for the customer's car.

## Next iterations

Automatic driver payouts (RazorpayX) and refunds · scheduled bookings · one-way and outstation trips · cancellation fees · maps address search · native apps (React Native can reuse `packages/shared`).
