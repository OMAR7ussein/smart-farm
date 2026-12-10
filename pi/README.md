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
├── tests/                  # pytest: scheduler + controller safety + automatic cycles
├── deploy/                 # systemd service, Mosquitto config + ACL
└── docs/                   # MQTT contract + Arabic setup guide
```

## Run the simulator on the laptop (Windows)
1. Install Python 3.11+ and Mosquitto for Windows (it runs as a service on port 1883).
2. In this folder:
   ```
   python -m venv .venv
   .venv\Scripts\activate
   pip install -r requirements.txt
   copy config.example.yaml config.sim.yaml
   python simulator.py config.sim.yaml --speed 5
   ```
   For a local Mosquitto with no passwords add `allow_anonymous true` + `listener 1883` to its config.
3. In a second terminal: `python tools/send_cmd.py watch config.sim.yaml` and in a third e.g.
   `python tools/send_cmd.py start 2 --liters 0.5 config.sim.yaml`.
   On a broker that uses `deploy/acl` add `--user server --password <server password>` (a device account may
   only publish its own reports and read its own commands).
   `--fail-flow` makes every run fail (tests the alert path).
   Automatic mode: `python tools/send_cmd.py auto 2 35 55 config.sim.yaml` (start below 35 %, water up to 55 %),
   then `python tools/send_cmd.py auto_now 2 config.sim.yaml` to start a cycle at once. In the simulator the water
   reaches the moisture sensor over ~1 simulated minute (`simulator.soak_s`), like real soil.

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
