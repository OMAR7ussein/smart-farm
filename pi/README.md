# Smart Farm — Raspberry Pi controller

Python 3 code for the Raspberry Pi 4 that runs the 6-plot irrigation: reads 6 soil-moisture sensors (2× ADS1115),
the tank level (ultrasonic) and the flow meter, drives 6 valve relays + the pump relay, and talks to the server over MQTT.
The MQTT contract the server must follow is in [docs/MQTT.md](docs/MQTT.md).

```
pi/
├── main.py                 # real Pi entry point
├── simulator.py            # same app on a laptop with simulated hardware
├── config.example.yaml     # copy to config.yaml (Pi) or config.sim.yaml (laptop)
├── smartfarm/
│   ├── app.py              # MQTT link, loops, offline buffer, commands
│   ├── controller.py       # irrigation engine + safety (one run at a time)
│   ├── scheduler.py        # once / daily / weekly schedules
│   ├── storage.py          # SQLite: settings, schedules, fired occurrences, outbox
│   ├── config.py
│   └── hardware/           # base.py (interface), real.py (GPIO/I2C), sim.py (simulator)
├── tools/                  # hardware tests, calibration, send_cmd.py (MQTT test client)
├── simulator-3d/           # 3D maquette simulator (same app + a local 3D page)
├── tests/                  # pytest: scheduler + controller safety + automatic cycles
├── deploy/                 # systemd service, Mosquitto config + ACL
└── docs/                   # MQTT contract + Arabic setup guide
```

## Run the simulator on the laptop (Windows)
1. Install Python 3.11+ and Mosquitto for Windows. The project's development broker runs on port **1884** with
   passwords and `deploy/acl` (started by `dev-start.ps1` in the project root); the Windows Mosquitto service on
   1883 is a different broker and is not used.
2. In this folder:
   ```
   python -m venv .venv
   .venv\Scripts\activate
   pip install -r requirements.txt
   copy config.example.yaml config.sim.yaml
   ```
   In `config.sim.yaml` set `mqtt.port: 1884`, and `device.id` / `device.secret` to `SEED_DEVICE_ID` /
   `SEED_DEVICE_SECRET` from `server\.env` (the demo Pi the seed created).
3. Start the broker (`dev-start.ps1` in the project root starts it with the server and website), then:
   `python simulator.py config.sim.yaml --speed 5`.
4. Without the website, from a second terminal: `python tools/send_cmd.py watch config.sim.yaml --user server
   --password <MQTT_PASSWORD from server\.env>` and in a third e.g.
   `python tools/send_cmd.py start 2 --liters 0.5 config.sim.yaml --user server --password <same>`
   (the ACL lets only the server account send commands; a device account may only publish its own reports).
   `--fail-flow` makes every run fail (tests the alert path).
   Automatic mode: `python tools/send_cmd.py auto 2 35 55 config.sim.yaml` (start below 35 %, water up to 55 %),
   then `python tools/send_cmd.py auto_now 2 config.sim.yaml` to start a cycle at once. In the simulator the water
   reaches the moisture sensor over ~1 simulated minute (`simulator.soak_s`), like real soil.

## 3D maquette simulator
The same Pi app with simulated hardware, plus a local 3D page of the maquette (`simulator-3d/reference/scene.json`)
that shows the live state and has test controls. To the website it is the real Pi: same MQTT contract, same device
id and secret from the config file.

One-time setup (Node.js 20+ for the page build; `websockets` only for the simulator, the real Pi's
`requirements.txt` does not change):
```
pip install -r requirements.txt -r simulator-3d\requirements.txt
cd simulator-3d
npm install
npm run build
cd ..
```
Whole dev setup in one command (project root; opens broker on 1884 → server → website → 3D simulator, each in its
own window): `powershell -ExecutionPolicy Bypass -File .\dev-start.ps1`, stop with `.\dev-stop.ps1`.

Only the simulator (the broker and the server already running), then open http://localhost:8090:
```
python simulator-3d\run.py config.sim.yaml
```
- `--port` changes the page port (default 8090); `--speed 1|10|60` sets the starting time speed.
- If `simulator-3d/dist/` is missing, `run.py` says so and prints the build commands (`dist/` is not committed).
- Time speed (1×/10×/60×) speeds up the physics only: drying, water soaking into the soil, tank and flow. The Pi's
  own timers stay on the real clock: schedules and the automatic-mode soak wait (`soak_min`).
- The page listens on 127.0.0.1 only. The test controls change only the simulated hardware; the Pi app and the
  website react to them as they would to the real maquette.
- The tank does not refill by itself here (use "Fill the tank" on the page).
- Local data goes to the same `*_sim.db` file as `simulator.py`, never to the real Pi's database file.
- Faults: moisture sensor dead (per plot), no water, flow sensor broken, pump failure, tank sensor dead, network
  down (the MQTT link drops without a goodbye, so the broker publishes the offline message; readings wait in the
  local buffer and are sent on reconnect).
- Quality (top bar): Auto (default), High, Medium, Low. Auto picks Medium on Intel graphics and drops a level by itself (with a short notice) if the page stays under 20 frames/s. Low: plain colours, simple plants and hoses, no shadows. The page draws at most 30 frames/s.
- Page development: `npm run dev` (port 5174, talks to a running `run.py` on 8090).

Demo script for the discussion: [simulator-3d/DEMO.md](simulator-3d/DEMO.md).

## Unit tests
```
pip install pytest
python -m pytest -q tests
```

## Real Raspberry Pi
Full step-by-step setup (new Pi → running service) in Arabic: [docs/دليل_تشغيل_الراسبيري.md](docs/دليل_تشغيل_الراسبيري.md).

## Design rules (don't break these)
- Only `smartfarm/hardware/` differs between the real Pi and the simulator.
- One plot irrigates at a time; valve opens before the pump, pump stops before the valve closes.
- A schedule that comes due while its plot is busy waits in the queue (never skipped as busy); manual/timed/auto
  starts on a busy plot are refused (`already_queued`).
- Relays are OFF from power-on (`gpio=...=op,dh` in `/boot/firmware/config.txt`, see the Arabic guide, step 13-ب-2)
  and stay driven OFF when the service stops: `close()` never releases the valve/pump pins, and the systemd unit's
  `ExecStopPost` (`pinctrl set … op dh`) forces them OFF after any stop, crash included. Keep its pin list and
  `dh`/`dl` the same as the `gpio=` line in config.txt.
- Every run is limited by `max_run_s` and stops on no-flow or empty tank.
- Automatic mode waters in pulses (`pulse_liters`, then `soak_min`, read again) until `target_pct`, limited by
  `max_pulses`, `max_cycle_liters` and a "moisture not rising" check; each pulse is a normal queued run.
- Schedules/automatic mode run from the last retained config even when the server is down or the subscription expired.
- All physical measurements in cm.
