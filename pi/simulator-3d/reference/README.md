# Maquette 3D reference (source of truth for the 3D simulator)

- `scene.json` — every object of the current maquette (base 110×110 cm, deck 100×100 cm, scale 1:50).
  Units: **mm**. Axes: X right, Y back, Z up. Each object has id, name, type, position/size (box/cylinder/tube…), color, and notes.
  Plots, trays, valves (VX), the tank (TK), pump, flow sensor, pipes/hoses and the control box are all here.
- `scene.py` — the Python script that generates scene.json (layout constants: PLOT_W/D, PX, ROW_*_Y, valves, tank…). Edit this, not the JSON.
- `entry_cm.js` — the three.js code used to build the existing viewer from scene.json (cameras, materials, labels in cm).
- `maquette_3d_viewer.html` — the current static viewer (open it in a browser to see the model).

Display all measurements in cm.
