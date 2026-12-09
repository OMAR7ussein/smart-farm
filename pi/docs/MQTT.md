# Smart Farm — MQTT contract (Pi ⇄ server)

All topics start with `sf/{device_id}/`. Payloads are JSON (UTF-8). Every message from the Pi includes
`device_id` and `ts` (ISO-8601 with the Pi's timezone, Africa/Cairo). Plots are numbered **1..6**.
MQTT username = `device_id`, password = the device secret. The server connects with its own account (`server`).

## Pi → server

| Topic | QoS / retain | Payload |
|---|---|---|
| `status` | 1, **retained** (also the Last Will) | `{"state":"online"\|"offline","reason"?,"version","simulated","plots"}` |
| `heartbeat` | 0, every 30 s | `{"uptime_s"}` — mark the device offline if nothing arrives for ~90 s |
| `telemetry` | 0, every 10 s (buffered while offline, sent later with the original `ts`) | see below |
| `event` | 1 | `run_started` / `run_finished`, see below |
| `alert` | 1 | `{"kind","message","plot"?,"run_id"?,"schedule_id"?,"reason"?}` |
| `ack` | 1 | `{"cmd_id","type","ok":bool,"error":null\|string}` |

telemetry:
```json
{"plots":[{"plot":1,"moisture_pct":42.5,"raw_v":1.67,"valve":false,"mode":"auto"}, ...],
 "tank_pct":80.0,"tank_level_cm":14.4,"flow_lpm":0.0,"pump":false,
 "active_run":null | {"run_id","plot","source","liters"},
 "queued":[{"plot":3,"source":"schedule"}]}
```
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
Alert kinds: `tank_low`, `sensor_fault`, `irrigation_failed`, `irrigation_stopped_early`, `irrigation_skipped`.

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
```
`meta` is copied into the run events untouched (use it for the audit log). Ack errors: `bad_plot`, `plot_disabled`,
`already_queued` (that plot already has a run running or waiting), `bad_liters`, `bad_duration`, `unknown_type`.
`stop` ends the plot's running run and cancels its waiting manual/timed runs; schedule runs already waiting for that
plot stay in the queue and start next. `stop_all` ends and cancels everything, schedule runs included
(those finish as `skipped` / `cancelled`).

config:
```json
{"max_run_s":300,"min_tank_pct":10,"no_flow_timeout_s":15,"auto_cooldown_min":30,"schedule_grace_min":10,
 "plots":[{"plot":1,"enabled":true,"mode":"manual"|"auto","threshold_pct":35,"auto_liters":0.5}, ...]}
```

schedules:
```json
[{"id":"s1","plot":3,"time":"06:30","liters":1.5,"repeat":"once","date":"2026-12-20","paused":false},
 {"id":"s2","plot":1,"time":"05:00","liters":0.8,"repeat":"daily","start_date":"2026-12-10","end_date":null,"paused":false},
 {"id":"s3","plot":4,"time":"18:00","liters":1.0,"repeat":"weekly","weekdays":[0,2,4],"paused":false}]
```
`weekdays`: 0 = Sunday … 6 = Saturday (same as JavaScript `getDay()`). Times are the Pi's local time (Africa/Cairo).

## Behaviour the server can rely on
- Only one plot irrigates at a time (one pump, one flow meter); other requests wait in a queue.
- A `start` command (manual / timed) or an automatic run for a plot that already has a run running or waiting is
  refused (`already_queued`). A schedule that comes due while its plot is busy — a manual run, or another
  schedule overlapping it — waits in the queue and runs after it; it is never skipped for being busy.
- Valve opens first, then the pump; pump stops first, then the valve closes.
- A run stops at: target liters, duration, `max_run_s`, no flow for `no_flow_timeout_s` (failed), or tank below `min_tank_pct`.
- Schedules and automatic mode keep running from the last retained config/schedules even if the server is down
  or the client's subscription expired. Blocking manual control for expired subscriptions is done on the server.
- If the Pi was off when a schedule was due (beyond `schedule_grace_min`), it reports `skipped / missed_device_off` when it starts.
