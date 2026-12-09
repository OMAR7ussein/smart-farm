"""Click each valve relay ON for 2 s, one by one, then the pump relay WITHOUT water connected.
Safety: keep the pump's 12 V supply unplugged (or no water in the hose) while testing the pump relay.
Run:  python3 tools/test_relays.py"""
import time

from _common import CFG
from gpiozero import OutputDevice

hw = CFG["hardware"]
ah = not hw["relay_active_low"]
valves = [OutputDevice(p, active_high=ah, initial_value=False) for p in hw["valve_pins"][: CFG["plots"]]]
pump = OutputDevice(hw["pump_pin"], active_high=ah, initial_value=False)
try:
    for i, v in enumerate(valves, 1):
        input(f"Press Enter to open valve {i} (GPIO {hw['valve_pins'][i-1]}) for 2 s...")
        v.on(); time.sleep(2); v.off()
    input(f"Press Enter to switch the PUMP relay (GPIO {hw['pump_pin']}) for 1 s — 12 V pump supply should be UNPLUGGED...")
    pump.on(); time.sleep(1); pump.off()
    print("Done. If a relay clicked the opposite way (on at start), flip relay_active_low in config.yaml.")
finally:
    pump.off()
    for v in valves:
        v.off()
