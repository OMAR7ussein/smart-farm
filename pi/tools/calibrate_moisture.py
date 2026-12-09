"""Read the 6 moisture sensors. Step 1: sensors in dry air -> note dry_v. Step 2: sensors in a cup of water
(only up to the line on the board) -> note wet_v. Paste both into calibration.moisture in config.yaml.
Run:  python3 tools/calibrate_moisture.py"""
import statistics
import time

from _common import CFG
from smartfarm.hardware.real import RealHardware

chans = RealHardware._init_adcs(CFG["hardware"]["moisture_channels"][: CFG["plots"]])


def avg(i):
    vals = []
    for _ in range(20):
        vals.append(chans[i].voltage)
        time.sleep(0.05)
    return statistics.mean(vals)


res = {}
for label in ("dry", "wet"):
    input(f"\nPut ALL sensors {'in dry air' if label == 'dry' else 'in water (up to the line)'} and press Enter...")
    res[label] = [avg(i) for i in range(len(chans))]
    for i, v in enumerate(res[label], 1):
        print(f"  plot {i}: {v:.3f} V")
print("\nPaste into config.yaml -> calibration.moisture:")
for d, w in zip(res["dry"], res["wet"]):
    print(f"    - {{dry_v: {d:.3f}, wet_v: {w:.3f}}}")
