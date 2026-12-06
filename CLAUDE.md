# Driver Booking App

npm workspaces monorepo: `apps/api` (Fastify + node:sqlite), `apps/customer`, `apps/driver`, `apps/admin` (React + Vite), `packages/shared`, `packages/web`. See README.md for scope and local development. On Windows use `npm.cmd` (PowerShell blocks `npm.ps1`).

Checks: `npm.cmd run typecheck`, `npm.cmd test`, `npm.cmd run build`.

## Deployment

| | |
|---|---|
| Server | 187.127.162.81 (Ubuntu 26.04, shared by about 15 students) |
| SSH | `ssh weshnu@187.127.162.81` (key login) |
| App name | `driverbooking` |
| Port | 3702 (on 127.0.0.1) |
| Address | https://driverbooking-weshnu.dhilber.in (customer `/`, driver `/driver/`, ops `/ops/`) |
| Code | `~/apps/driverbooking/` (git clone of github.com/vishnuramachandrankn/Driver-Booking-App, public) |
| Database | `~/data/driverbooking/driverbooking.db` |
| Backups | `~/data/driverbooking/backups/` (cron, 21:21 UTC daily, 14 days kept) |
| Settings and secrets | `~/.config/driverbooking.env` (chmod 600, never in git) |
| Service | `~/.config/systemd/user/driverbooking.service` (copy of `deploy/driverbooking.service`) |

The service runs `node dist/server.js` in `apps/api`; the API also serves the three built web apps.

### Update after pushing to GitHub

```
ssh weshnu@187.127.162.81 "cd ~/apps/driverbooking && git pull && npm ci && npm run build && systemctl --user restart driverbooking"
```

Then check:

- `systemctl --user status driverbooking --no-pager` says `active (running)`
- `curl -s http://127.0.0.1:3702/api/health` returns `{"ok":true}`
- Logs: `journalctl --user -u driverbooking -n 50 --no-pager`

### Admin login codes

In production the ops login code is not shown on screen. After tapping "Send code", read it from the log:

```
ssh weshnu@187.127.162.81 "journalctl --user -u driverbooking --no-pager -n 200 | grep -F '[otp]' | tail -3"
```

Admin numbers are `ADMIN_PHONES` in the settings file; restart the service after changing it.

### Google sign-in

Customers and drivers can use "Continue with Google"; admins use phone login only. The OAuth web client lives in Google Cloud project "Driver booking" (`diesel-nova-516906-b8`, owned by the project's Google account) under Google Auth Platform → Clients. Its client ID is `GOOGLE_CLIENT_ID` in the settings file (public, not a secret). The client secret is not used. Allowed origins: the live address, `http://localhost`, `:5173`, `:5174`. The app is in Testing mode, so only the test users listed under Audience can sign in.

### Online payments (Razorpay)

Off until `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` are in the settings file (restart after changing). The customer pays the final fare after the trip; cash still works. Webhook: `https://driverbooking-weshnu.dhilber.in/api/payments/razorpay/webhook`, events `payment.captured`, `order.paid`, `payment.failed`, secret in `RAZORPAY_WEBHOOK_SECRET`. Payment rows are in the `payments` table; ops sees them at `GET /api/admin/payments`. Driver balance (`driver_ledger`): positive = driver owes us (cash commission), negative = we owe the driver (online earning). A `paid_twice` event or `[razorpay] ... needs a refund` log line means a cash trip was also paid online: refund it in the Razorpay Dashboard.

### Server rules

1. No sudo or root: never `sudo`, `apt` or `npm install -g`. Anything needing root goes to the instructor.
2. Stay inside /home/weshnu; never touch anything not created for this account.
3. Listen on 127.0.0.1 only, on ports 3700–3799 (3700 tuition, 3701 reserved for quickbill, 3702 this app), including test runs.
4. Don't touch the web server, firewall or DNS.
5. Secrets only in `~/.config/<app>.env` (chmod 600), never in git or this file.
6. Keep apps running with `systemctl --user` services, not pm2, nohup, screen or `&`.
