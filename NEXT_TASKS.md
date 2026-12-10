# Next tasks — start ONLY after all website steps are finished and committed

## 1. 3D maquette simulator connected to the website
Build a visual 3D simulator of our maquette that runs on my laptop and acts as a real device for the website.

Location: pi/simulator-3d/ (inside the project, NOT part of the website — customers never see it).
Run: one command starts pi/simulator.py (same Pi logic, simulated hardware) + a local web page with the 3D view, e.g. http://localhost:8090. To the website it must look exactly like a real Raspberry Pi (same MQTT contract, same device id/secret), so nothing in the website or server changes when the real Pi arrives.

3D model:
- Reuse the existing maquette model in pi/simulator-3d/reference/ (scene.json is the source of truth: base 110×110 cm, deck 100×100 cm, 1:50, units mm; scene.py generates it; entry_cm.js is the current three.js viewer; maquette_3d_viewer.html shows the current look). Don't redraw it from scratch.
- three.js, everything bundled locally (works offline at the discussion, no CDN).

Live state from the simulator (updated in real time, e.g. WebSocket from the simulator process):
- Valves: open/closed (color + small handle rotation), pump on/off (vibration/rotation).
- Water flowing: animated water particles/flow along the actual hose/pipe path from tank → pump → flow sensor → the open valve → the plot, only while water really flows.
- Tank: water level goes down/up with the simulated liters.
- Soil in each plot: color gets darker as moisture rises; small label per plot with moisture %.
- Flow sensor reading (L/min), liters delivered in the current run, current run source (manual/timed/auto/schedule), auto cycle pulses and soak waiting.
- Controller online/offline state.

Camera / zoom (important):
- Orbit, pan and smooth zoom down to the small details (water moving in a hose, a valve, the flow sensor, soil surface).
- Preset views: full maquette, top view, each plot 1–6, tank + pump, control box.
- Click an object to focus and zoom on it and show a small info card (name, live values, sizes in cm).

Manual controls panel (to test the website):
- Set moisture of any plot, refill/empty the tank.
- Faults: moisture sensor dead (per plot), flow sensor broken / no water flowing, pump failure, tank sensor dead, disconnect the network (device goes offline, buffers, reconnects).
- Time speed (1×, 10×, 60×) for drying and schedules.
All changes must go through the simulated hardware layer, so the Pi logic and the website react exactly as they would with the real device.

Also:
- Arabic (Egyptian colloquial, same style as the website) and English, dark/light like the website palette (#2E6B45 green, #2B7BB0 water), no "AI look".
- Works smoothly on my laptop (5th-gen i5, 6 GB RAM, integrated graphics): keep polygons and effects light, cap the frame rate, and offer a "low quality" switch.
- Add a short section to pi/README.md (how to run it) and a demo script for the discussion: website on one side, 3D on the other.
- Test it end to end with the website (manual run, timed, schedule, auto cycle, faults, offline) and send me screenshots, including close-up zoom on water flowing in a hose.
- Ask me before adding anything not written here.
