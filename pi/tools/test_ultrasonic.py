"""Print the distance to the water surface every second (Ctrl+C to stop).
Use it to fill calibration.tank.distance_full_cm (tank full) and distance_empty_cm (tank empty).
Run:  python3 tools/test_ultrasonic.py"""
import time

from _common import CFG
from gpiozero import DistanceSensor

us = CFG["hardware"]["ultrasonic"]
s = DistanceSensor(echo=us["echo_pin"], trigger=us["trigger_pin"], max_distance=1.0, queue_len=5)
while True:
    print(f"{s.distance * 100:6.1f} cm")
    time.sleep(1)
