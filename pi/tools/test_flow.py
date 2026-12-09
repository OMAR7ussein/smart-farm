"""Measure flow_pulses_per_liter: opens VALVE 1 and the pump, you collect the water in a measuring jug,
press Enter to stop, then type how many liters you collected.
Run:  python3 tools/test_flow.py"""
import threading
import time

from _common import CFG
from gpiozero import DigitalInputDevice, OutputDevice

hw = CFG["hardware"]
ah = not hw["relay_active_low"]
count = 0
lock = threading.Lock()


def pulse():
    global count
    with lock:
        count += 1


flow = DigitalInputDevice(hw["flow_pin"], pull_up=True)
flow.when_activated = pulse
valve = OutputDevice(hw["valve_pins"][0], active_high=ah, initial_value=False)
pump = OutputDevice(hw["pump_pin"], active_high=ah, initial_value=False)
try:
    input("Put plot 1's hose in a measuring jug, then press Enter to START...")
    valve.on(); time.sleep(0.5); pump.on()
    t0 = time.time()
    input("Press Enter to STOP (after ~0.5-1 liter)...")
finally:
    pump.off(); time.sleep(0.2); valve.off()
secs = time.time() - t0
liters = float(input("How many liters are in the jug? (e.g. 0.75): "))
print(f"pulses={count}  time={secs:.1f}s  ->  flow_pulses_per_liter: {count / liters:.0f}")
print(f"flow ≈ {liters / secs * 60:.2f} L/min")
