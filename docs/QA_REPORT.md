# QA report: whole system with the 3D simulator

Run on the development laptop (Windows 10, Intel HD Graphics 5500), with the dev stack from `dev-start.ps1`:
broker 1884, server 4000, website 5173, 3D simulator 8090. Status: **PASS**, **FAIL**, **FIXED** (was failing, fixed
with a regression test), **NOT TESTED** (needs hardware or services this laptop does not have; steps below).

## Part 1: 3D graphics (pi/simulator-3d)

| Check | Result |
| --- | --- |
| `npm run build` | PASS |
| `pytest tests/test_sim3d.py` (23) | PASS |
| Low / Medium / High load with water flowing, no console errors | PASS |
| Auto picks Medium on Intel HD 5500 | PASS |
| Auto drops a level and shows a notice under 20 fps (GPU faked as GeForce → High → Medium) | PASS |
| Water fills tank → pump → flow meter → manifold → valve → dripper, stops with the flow, outlet hose drains (~8 s) | PASS (state + pixel count) |
| Assets: CC0, local, 1.4 MB, `src/assets/SOURCES.md` | PASS |

Frame rate (frames/s, page capped at 30, 1280×760):

| Level | Intel HD 5500 | Software only (SwiftShader, no GPU) |
| --- | --- | --- |
| Low | 30 | ~2 |
| Medium | 30 | ~0.5 |
| High | 11–16 | ~0.2 |

## Part 2: verification

### 1. Baseline

| Check | Result |
| --- | --- |
| Server tests (vitest, 152) | PASS |
| Pi tests (pytest tests, 50) | FIXED: `test_other_plots_and_schedules_run_while_a_plot_soaks` was timing-flaky (fixed tick count vs a 0.6 s real soak); now waits for the run itself. Passes 5/5 under CPU load. |
| Client lint (oxlint) | PASS |
| Client build | PASS |

### 2. Link: website ↔ server ↔ MQTT ↔ simulator

| Check | Result |
| --- | --- |
| Telemetry (every few s) and heartbeat reach the broker; website `lastTelemetryAt` moves | PASS |
| Network unplugged in the simulator → broker publishes the will `offline / lost` at once → website controller OFFLINE | PASS |
| Network back → `online` status → website ONLINE; buffered messages sent | PASS |
| Retained config + schedules on `sf/dev-001/config` and `/schedules` | PASS |
| Pi restarted (process killed), plot 2 switched to automatic while it was down → after start: "settings updated", "2 schedules loaded", plot 2 = auto | PASS |
| Mode change while online reaches the Pi within 2 s | PASS |

### 3. Irrigation (website API → server → MQTT → Pi; checked on the history row, the Pi state and the website)

Scripts used: manual / safety / auto scenario runners (Node + the simulator WebSocket), not part of the repo.

| Check | Result |
| --- | --- |
| Manual by litres (0.2 L): RUNNING row while it runs, DONE 0.204 L, Pi idle, website pump off | PASS |
| Manual by duration (6 s): DONE, TIMED, ~7 s | PASS |
| Stop: STOPPED_EARLY `user_stop`, valve closed, pump off | PASS |
| Start while another run is active: accepted, queued, runs after, never two valves open | PASS |
| Stop-all: running → STOPPED_EARLY, queued → SKIPPED `cancelled`, still idle 5 s later | PASS |
| Duration above the farm max → 400 `DURATION_TOO_LONG`; litres > 100 → 400 | PASS |
| Pi time limit: farm max 10 s, open-ended run ends at 10 s (`max_duration`) | PASS |
| No flow (pump dry): FAILED `no_flow`, all closed, IRRIGATION_FAILED alert on the website | PASS |
| Tank below the minimum: SKIPPED `tank_empty`, pump never runs | PASS |
| Tank runs low mid-run: STOPPED_EARLY `tank_empty`, all closed | PASS |
| Auto: starts below X%, 0.5 L pulses, ≥ 30 s soak, ends `target_reached`, one history row per cycle | PASS |
| Auto: cooldown, no new cycle right after one ends | PASS |
| Auto: start-now starts a cycle (also during the cooldown); stop ends it | PASS |
| Auto: moisture not rising over 3 pulses → FAILED `moisture_not_rising` + alert | PASS |
| Auto: 2 L max per cycle → STOPPED_EARLY `max_liters` (2.05 L) | PASS |
| Scheduled: once, daily, weekly (today) each ran once (DONE); weekly (other day), paused and deleted did not run; edited (moved earlier) ran at the new time | PASS |
| Offline: broker stopped mid-run → Pi offline, keeps running, finishes and closes everything; website keeps RUNNING; broker back → synced as DONE, one row, no duplicates | PASS |
| Expired subscription: website read-only; start / mode / schedule / farm writes → 403 (Client and Member); reads OK; stop and stop-all allowed and work; the Pi keeps irrigating (a schedule ran); dates restored afterwards | PASS |

### 4. Permissions (checked on the API; a temporary second farm was created and deleted)

| Check | Result |
| --- | --- |
| Member: only own farm; only plots with access (1, 2, 3) listed; other plots / farms hidden | PASS |
| Member: start/stop only with controlIrrigation (view-only and no-access plots → 403/404); mode change needs controlIrrigation; rename needs editPlots | PASS |
| Member: schedules on a view-only plot, history of a no-access plot, farm history filtered to allowed plots | PASS |
| Member: no stop-all, farm settings, user creation or audit (403); devices visible with viewDevices | PASS |
| Client: own farm only; another farm, its plots, its irrigation and audit hidden/refused | PASS |
| Client: cannot add plots, create Clients/Admins, edit Admin/Owner, list subscriptions; own audit OK | PASS |
| Admin: sees every farm, controls irrigation; cannot create Admins, edit/delete the Owner, or manage subscriptions without the Owner's permission | PASS |
| Owner: subscriptions OK; own account only via /me; no login → 401 | PASS |

### 5. UI smoke test (browser, no screenshots)

Owner, Admin, Client, Member × (Arabic + light, English + dark): 54 page visits, all 16 Irrigation tabs clicked.

| Check | Result |
| --- | --- |
| No page errors, no failed API calls, no untranslated keys on any page | PASS |
| Arabic and English applied; dark theme applied (Owner keeps LIGHT: saved in the profile, by design) | PASS |
| Only console message: the silent session refresh on the login page answers 401 before signing in (expected) | PASS |

### 6. NOT TESTED here (needs hardware or services this laptop doesn't have)

| Item | Why | Steps for you |
| --- | --- | --- |
| Docker stack (`docker-compose.yml`) | Docker isn't installed on this laptop | On the server: DEPLOY.md §2–5. Then `docker compose ps` (all "healthy"), open the site, log in, start/stop one run. |
| Caddy HTTPS (`deploy/Caddyfile`) | Needs a real domain pointing to the server | DEPLOY.md §3 and §5: set the domain, `docker compose up -d`, open `https://<domain>`, check the padlock and that `http://` redirects to `https://`. |
| Real SMTP email | Dev has `SMTP_HOST` empty (emails go to the server log) | Set the SMTP_* values in `.env` (see `server/.env.example`), then "Forgot password" on the login page and an invite from Users; both emails must arrive. |
| Google Drive backups (rclone) | Needs your Google account | DEPLOY.md §8.1 once; then `docker compose run --rm backup node scripts/backup.mjs` and `docker compose run --rm backup rclone lsf -R gdrive-crypt:` to see the backup; try a restore with §8.2 on a test copy. |
| Real GPIO (relays, pump, valves, flow sensor, ultrasonic, moisture ADC) | No Raspberry Pi here | Arabic Pi guide (pi/docs). Run `pi/tools/test_relays.py`, `test_flow.py`, `test_ultrasonic.py`, `calibrate_moisture.py` with the water disconnected first, then one 0.2 L run from the website and compare the litres with a measuring jug. |
| Broker TLS / passwords on the real server | Dev broker is local, no TLS | DEPLOY.md §4 and §10: Pi connects with its own account; a wrong password is refused; the Pi can't publish to another device's topics. |

## Summary

- Graphics: Medium is the default on this laptop and holds the 30 fps cap; High 11–16 fps; Low 30 fps.
- Checklist rows: 45 PASS, 1 FIXED, 6 NOT TESTED, 0 FAIL (the rows cover about 100 scripted checks).
- Bug fixed: `pi/tests/test_controller.py` soak test was timing-flaky (fails on a busy machine).
- No product bugs found in the link, irrigation, permissions or UI checks.
