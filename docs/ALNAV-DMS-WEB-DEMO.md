# ALNAV DMS — KABUZEN web demo (no-login browser mode)

Owner decision (29 Nov 2026): the shareable web link opens a demo without login; the downloaded app keeps accounts.

## Which version does what
| Where the app runs | Mode |
|---|---|
| Browser tab (navyhub.app link) | **Web demo** — opens straight to the dashboard, no login, "Welcome KABUZEN" |
| Android / iOS app (Capacitor shell) | Real app — login required |
| Installed home-screen PWA (display-mode standalone) | Real app — login required |
| Browser tab with `?login=1` | Real app sign-in on that device (remembered); `?demo=1` returns to the demo |

Detection: `src/app/demo/mode.ts` (`IS_WEB_DEMO`).

## Data in the demo
- Fictional dataset in `src/app/demo/data.ts`: 39 crew (names invented, NRP `DEMO-…`), 19 stock items across classes I–IX, movements, 12 assets, fault reports, 7 days of PHST orders + Section C checklists, Jaga Laut rotation, archive reports, 7 demo accounts.
- Served **in the browser**: supabase-js gets a `fetch` replacement; no request reaches the production database. Writes (tick a checklist, report a fault, save an account) live only in that tab's memory and vanish on reload.
- **Only real value:** the vessel position. `GET /api/demo-position` returns the latest real fix (time, lat/lon, SOG, COG, source, accuracy — nothing else) using the server-side service key. Owner approved this (the fix comes from the Admin iPad, `admin_device_gps`). Without the key (e.g. Preview) the demo uses a fallback position and says so in the source field.
- The navigation simulation starts by itself from that position (memory only, labelled DEMO; heading = "DEMO gyro").

## Disabled in the demo
Master GPS "Activate" (no real session), idle auto-logout, document storage downloads. The sign-out button becomes "sign in to the real app".

## Not changed
RLS, schema, edge functions and the login flow of the real app are unchanged.
