# Demo script: website + 3D maquette simulator

About 10 minutes. Two windows side by side: the website (logged in as the demo client) and the 3D page
(http://localhost:8090). Everything below is real: the website talks to the simulated Pi over MQTT exactly as it
will talk to the maquette.

## Before the discussion
1. In PowerShell, in the project root (`F:\Collage\Graduation Project\Code`):
   ```
   powershell -ExecutionPolicy Bypass -File .\dev-start.ps1
   ```
   It opens 4 windows in order and waits for each one: MQTT broker (port 1884, passwords + ACL),
   server (4000), website (5173), 3D simulator (8090). Keep the windows open.
2. Open the website at http://localhost:5173 and the 3D page at http://localhost:8090.
3. On the 3D page: "Fill the tank", time speed 1×, all faults off. Quality (top bar): "Auto" picks Medium on Intel graphics and drops a level by itself if the page stays under 20 frames/s; pick "Low" by hand on a very weak laptop.
4. On the website, check the farm shows the device online, and dismiss the old alerts: the website keeps one
   open alert per kind (tank low, sensor fault), so an old open one hides the new one in scene 5.
5. Create the schedule for scene 3 now, a couple of minutes ahead of the clock (for example 3 minutes, plot 6,
   0.2 L, once). Schedules follow the real clock; the time speed buttons do not move them.

## 1. The maquette (1 min)
- "Whole maquette", then "Top": tank, pump, flow meter, 6 valves, 6 plots, control box.
- Click any part (a valve, the pump, the control box): the camera flies to it and the card shows its name, its
  size in cm and its live values. Scroll to zoom in to the details.

## 2. Manual and timed watering (2 min)
- Website: Irrigation → plot 1 → manual, 0.3 L.
- 3D page: valve 1 turns blue and its handle turns, the pump shakes, water moves through the hoses from the tank
  to plot 1, the tank level goes down, and the flow, litres and source show on the side.
- Zoom into a hose ("Plot 1" view, then scroll on the hose) to show the water moving inside it.
- When it ends: plot 1 soil gets darker and its moisture goes up; the website shows the run as done with the litres.
- Same with a timed run (plot 3, 15 seconds).

## 3. Schedule (1 min)
- The schedule from "Before the discussion" starts by itself at its time: the website shows "Irrigating now"
  with source "schedule", and the 3D page shows plot 6 watering.

## 4. Automatic mode (2 min)
- Before the demo, set the automatic-mode soak wait on the website to 0.5 min (put it back to 3 after). The Pi
  waits that time on its own clock; the time speed does not shorten it (it only speeds up the simulated soil).
- Plot 4 is automatic. Move its moisture slider down to 20 % and press time speed 60×.
- The Pi waters in pulses: a short pulse, then "soaking" while the water reaches the sensor, then it reads again.
  The side panel shows the pulse count and the soak time left. It stops at the target moisture.
- Set the time speed back to 1×.

## 5. Faults and alerts (3 min)
Turn each fault on from "Test controls", show the website alert, then turn it off.
- No water: start a run; the Pi sees no flow and stops the run; the website shows a failed run and an alert.
- Pump failure: the same, with the pump not pushing water.
- Flow sensor broken: water flows on the 3D page, but the sensor reads 0, so the Pi stops the run for safety.
- Moisture sensor dead (plot 3): the plot label shows "sensor dead"; the website gets a sensor alert.
- Tank sensor dead: the website gets a sensor alert.
- Empty tank (slider to 2 %): a new run is refused and the website shows "tank low".

## 6. Network down (1 min)
- Turn "Network" off: the website shows the device offline within seconds (the broker sends the offline message).
- Change plot 5 moisture while offline: the Pi keeps working and keeps its readings.
- Turn "Network" on: the device is online again and the readings from the outage reach the website charts.

## After the demo
Turn every fault off, "Fill the tank", time speed 1×. Then stop everything (project root):
```
powershell -ExecutionPolicy Bypass -File .\dev-stop.ps1
```

## If the website shows the device offline
- Run `dev-start.ps1` again: it starts only what is not running and never starts a second copy.
- The broker for this project runs on port 1884 (the Windows Mosquitto service on 1883 is a different broker).
  `server\.env` must have `MQTT_URL=mqtt://localhost:1884` and `pi\config.sim.yaml` `mqtt.port: 1884`;
  `dev-start.ps1` checks both and says what to change.
- The broker passwords are made from `server\.env` (`MQTT_USER` / `MQTT_PASSWORD`) and `pi\config.sim.yaml`
  (`device.id` / `device.secret`) each time `dev-start.ps1` starts it, so after changing one of those, run
  `dev-stop.ps1` then `dev-start.ps1`.
