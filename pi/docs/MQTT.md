# Smart Farm — MQTT contract (Pi ⇄ server)

All topics start with `sf/{device_id}/`. Payloads are JSON (UTF-8). Every message from the Pi includes
`device_id` and `ts` (ISO-8601 with the Pi's timezone, Africa/Cairo). Plots are numbered **1..6**.
MQTT username = `device_id`, password = the device secret. The server connects with its own account (`server`).
The broker ACL (`deploy/acl`) enforces the directions below: a device may only publish its own `status`, `heartbeat`,
`telemetry`, `event`, `alert`, `ack` and read its own `cmd`, `config`, `schedules`; the server the other way round.

**Connection.** On the maquette (broker on the Pi or the laptop): port 1883, no TLS. In production the Pis
connect to the cloud broker over **TLS only** on port **8883** (DEPLOY.md); the certificate is a public
Let's Encrypt one, so the Pi needs no CA file. In the Pi's `config.yaml`:

```yaml
mqtt:
  host: farm.example.com   # the server's domain (APP_DOMAIN)
  port: 8883
  tls: true
  ca_file: null            # null = the system's trusted CAs; a path only for a private CA
```

A plain (non-TLS) connection, a wrong certificate or a wrong password is refused by the broker.

## Pi → server

| Topic | QoS / retain | Payload |
|---|---|---|
| `status` | 1, **retained** (also the Last Will) | `{"state":"online"\|"offline","reason"?,"version","simulated","plots"}` |
| `heartbeat` | 0, every 30 s | `{"uptime_s"}` — mark the device offline if nothing arrives for ~90 s |
| `telemetry` | 0, every 10 s (buffered while offline, sent later with the original `ts`) | see below |
| `event` | 1 | `run_started` / `run_finished` / `run_cycle_finished`, see below |
| `alert` | 1 | `{"kind","message","plot"?,"run_id"?,"schedule_id"?,"reason"?}` |
| `ack` | 1 | `{"cmd_id","type","ok":bool,"error":null\|string}` |

telemetry:
```json
{"plots":[{"plot":1,"moisture_pct":42.5,"raw_v":1.67,"valve":false,"mode":"auto"}, ...],
 "tank_pct":80.0,"tank_level_cm":14.4,"flow_lpm":0.0,"pump":false,
 "active_run":null | {"run_id","plot","source","liters"},
 "queued":[{"plot":3,"source":"schedule"}],
 "cycles":[{"cycle_id","plot":1,"pulses":2,"liters":0.4,"target_pct":55,"phase":"pulse"|"soak","soak_left_s":95|null}]}
```
`cycles` = automatic cycles in progress (see "Automatic mode").
`moisture_pct` / `tank_pct` are `null` when a sensor fails (an alert `sensor_fault` is sent once).

event:
```json
{"type":"run_finished","run_id":"a1b2c3","plot":2,
 "source":"manual"|"timed"|"auto"|"schedule",
 "target_liters":1.5|null,"duration_s":120|null,"schedule_id":"s1"|null,"occurrence":"s1@2026-12-20T06:30"|null,
 "cmd_id":"..."|null,"meta":{...},"started_at":"...","ended_at":"...",
 "result":"done"|"stopped_early"|"failed"|"skipped",
 "reason":null|"user_stop"|"max_duration"|"no_flow"|"tank_empty"|"plot_disabled"|"cancelled"|"missed_device_off"|"device_shutdown",
 "liters":1.48}
```
`run_started` has the same fields without result/reason/liters/ended_at. Save every `run_finished` in irrigation history.

A pulse of an automatic cycle is a normal run with `source:"auto"`; its `meta` also carries
`{"cycle_id":"9f8e7d6c5b4a","pulse":2,"trigger":"auto"|"auto_now","target_pct":55,"moisture":41.5}`
(`moisture` = the reading just before that pulse). Only the first pulse of an `auto_now` cycle has the command's `cmd_id`.
When the cycle ends:
```json
{"type":"run_cycle_finished","cycle_id":"9f8e7d6c5b4a","plot":1,"trigger":"auto"|"auto_now","cmd_id":"..."|null,"meta":{...},
 "target_pct":55,"moisture_start":31.2,"moisture_end":56.0|null,"pulses":4,"liters":0.8,
 "started_at":"...","ended_at":"...",
 "result":"done"|"stopped_early"|"failed",
 "reason":"target_reached"|"max_pulses"|"max_liters"|"moisture_not_rising"|"sensor_fault"|"no_flow"|"tank_empty"|
          "user_stop"|"cancelled"|"plot_disabled"|"mode_changed"|"max_duration"|"device_shutdown"|"device_restart"}
```
`run_cycle_finished` always comes after the `run_finished` of its last pulse. `device_restart`: the Pi stopped (power cut,
crash) during the cycle and reports it when it starts again.

Alert kinds: `tank_low`, `sensor_fault`, `irrigation_failed`, `irrigation_stopped_early`, `irrigation_skipped`.
An automatic cycle that ends on `moisture_not_rising` / `sensor_fault` sends `irrigation_failed`, on `max_pulses` /
`max_liters` `irrigation_stopped_early`, with `run_id` = the `cycle_id` and that `reason`. A cycle ended by a failed
pulse (no flow, tank empty …) sends no extra alert: the pulse already did.

## Server → Pi

| Topic | QoS / retain | Payload |
|---|---|---|
| `cmd` | 1, not retained | commands below |
| `config` | 1, **retained** | irrigation settings (full object every time) |
| `schedules` | 1, **retained** | the FULL list of this device's schedules (send again after any change) |

Commands (always include a unique `cmd_id`; the Pi answers on `ack`):
```json
{"cmd_id":"c1","type":"start","plot":2,"liters":1.0,"meta":{"user_id":"u7"}}   // manual, stops at 1 L
{"cmd_id":"c2","type":"start","plot":2,"duration_s":120}                       // timed
{"cmd_id":"c3","type":"start","plot":2}                                        // manual until "stop" (max_run_s limit)
{"cmd_id":"c4","type":"stop","plot":2}
{"cmd_id":"c5","type":"stop_all"}
{"cmd_id":"c6","type":"sync"}                                                  // re-send status + telemetry now
{"cmd_id":"c7","type":"auto_now","plot":1,"meta":{"user_id":"u7"}}             // automatic cycle now, up to target_pct
```
`meta` is copied into the run events untouched (use it for the audit log). Ack errors: `bad_plot`, `plot_disabled`,
`already_queued` (that plot already has a run running or waiting, or an automatic cycle), `bad_liters`, `bad_duration`,
`unknown_type`; for `auto_now` also `not_auto` (the plot isn't in automatic mode), `at_target` (moisture already
≥ `target_pct`), `no_moisture` (its moisture sensor isn't answering).
`stop` ends the plot's running run and its automatic cycle (`user_stop`), and cancels its waiting manual/timed/auto runs; schedule runs already waiting for that
plot stay in the queue and start next. `stop_all` ends and cancels everything, schedule runs included
(those finish as `skipped` / `cancelled`).

config:
```json
{"max_run_s":300,"min_tank_pct":10,"no_flow_timeout_s":15,"auto_cooldown_min":30,"schedule_grace_min":10,
 "pulse_liters":0.2,"soak_min":3,"max_pulses":10,"max_cycle_liters":2.0,
 "plots":[{"plot":1,"enabled":true,"mode":"manual"|"auto","start_below_pct":35,"target_pct":55}, ...]}
```
Any field left out keeps the Pi's default (config.yaml). `start_below_pct` < `target_pct`, both 5..95.
(Before v1.1 plots had `threshold_pct` + `auto_liters`; a Pi still reads `threshold_pct` as `start_below_pct`.)

schedules:
```json
[{"id":"s1","plot":3,"time":"06:30","liters":1.5,"repeat":"once","date":"2026-12-20","paused":false},
 {"id":"s2","plot":1,"time":"05:00","liters":0.8,"repeat":"daily","start_date":"2026-12-10","end_date":null,"paused":false},
 {"id":"s3","plot":4,"time":"18:00","liters":1.0,"repeat":"weekly","weekdays":[0,2,4],"paused":false}]
```
`weekdays`: 0 = Sunday … 6 = Saturday (same as JavaScript `getDay()`). Times are the Pi's local time (Africa/Cairo).

## Automatic mode
For a plot with `mode:"auto"`, when its moisture is below `start_below_pct` (checked every 30 s, not again within
`auto_cooldown_min` after the plot's last cycle ended — the Pi keeps that time, so a restart doesn't reset it), or on an `auto_now` command, the Pi runs a **cycle**:
1. queue a pulse of `pulse_liters` (a normal run, one plot at a time — other plots and schedules use the pump meanwhile);
2. after it, wait `soak_min` for the water to soak in, then read the moisture;
3. ≥ `target_pct` → done (`target_reached`); otherwise the next pulse, until `max_pulses` / `max_cycle_liters`
   (the last pulse is cut to what is left), or the moisture rose less than 1 % over 3 pulses (`moisture_not_rising`).
A pulse that fails (no flow, tank empty …) ends the cycle. While a cycle runs (also while soaking) the plot is busy:
`start` / `auto_now` get `already_queued`; schedules still queue as usual.

## Behaviour the server can rely on
- Only one plot irrigates at a time (one pump, one flow meter); other requests wait in a queue.
- A `start` / `auto_now` command or an automatic cycle for a plot that already has a run running or waiting, or a
  cycle, is refused (`already_queued`). A schedule that comes due while its plot is busy — a manual run, or another
  schedule overlapping it — waits in the queue and runs after it; it is never skipped for being busy.
- Valve opens first, then the pump; pump stops first, then the valve closes.
- A run stops at: target liters, duration, `max_run_s`, no flow for `no_flow_timeout_s` (failed), or tank below `min_tank_pct`.
- Schedules and automatic mode keep running from the last retained config/schedules even if the server is down
  or the client's subscription expired. Blocking manual control for expired subscriptions is done on the server.
- If the Pi was off when a schedule was due (beyond `schedule_grace_min`), it reports `skipped / missed_device_off` when it starts.
