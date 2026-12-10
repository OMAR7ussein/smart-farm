"""Simulated hardware for testing on a laptop: soil dries slowly, gets wet when its valve runs,
water flows only when the pump AND at least one valve are on, and the tank empties as water flows.
Water soaks in gradually: the moisture reading rises over ~soak_s (simulated seconds) after watering,
like a real sensor a few cm below the surface, so the automatic mode's soak-and-check logic is exercised."""
from __future__ import annotations

import logging
import math
import random
import threading
import time

from .base import Hardware

log = logging.getLogger(__name__)


class SimHardware(Hardware):
    def __init__(self, cfg: dict):
        sim = cfg["simulator"]
        cal = cfg["calibration"]
        self.plots = cfg["plots"]
        self.speed = float(sim["speed"])  # >1 makes time pass faster (drying / filling)
        self.flow_lpm = float(sim["flow_lpm"])
        self.tank_capacity = float(sim["tank_liters"])
        self.dry_rate = float(sim["dry_rate_pct_per_min"])
        self.soak_s = float(sim.get("soak_s", 60))  # time constant of the soak (simulated seconds)
        self.ppl = float(cal["flow_pulses_per_liter"])
        self.cal_m = cal["moisture"]
        self.cal_t = cal["tank"]

        self.valves = [False] * self.plots
        self.pump = False
        self.moisture = [random.uniform(35, 70) for _ in range(self.plots)]  # % per plot
        self.soaking = [0.0] * self.plots  # % of moisture still on its way down to the sensor
        self.tank_liters = self.tank_capacity
        self._pulses = 0.0
        self.fail_flow = False  # set True to simulate a broken flow sensor / clogged pipe
        self._lock = threading.Lock()
        self._t = time.monotonic()

    def _step(self):
        with self._lock:
            now = time.monotonic()
            dt = (now - self._t) * self.speed
            self._t = now
            absorb = 1 - math.exp(-dt / self.soak_s) if self.soak_s > 0 else 1.0
            for i in range(self.plots):
                reached = self.soaking[i] * absorb
                self.soaking[i] -= reached
                self.moisture[i] = min(95.0, max(5.0, self.moisture[i] + reached - self.dry_rate * dt / 60))
            open_valves = [i for i, v in enumerate(self.valves) if v]
            if self.pump and open_valves and self.tank_liters > 0 and not self.fail_flow:
                liters = min(self.tank_liters, self.flow_lpm * dt / 60)
                self.tank_liters -= liters
                self._pulses += liters * self.ppl
                for i in open_valves:
                    # ~1 liter brings a dry maquette tray up by ~40 % (reaching the sensor gradually)
                    self.soaking[i] += 40 * liters / len(open_valves)
            if self.tank_liters <= 0.05 * self.tank_capacity and not self.pump:
                log.info("[sim] tank refilled")
                self.tank_liters = self.tank_capacity

    # outputs
    def set_valve(self, plot, on):
        self._step()
        self.valves[plot - 1] = bool(on)

    def set_pump(self, on):
        self._step()
        if on and not any(self.valves):
            log.warning("[sim] pump switched on with all valves closed!")
        self.pump = bool(on)

    # inputs (return what the real sensors would)
    def moisture_voltage(self, plot):
        self._step()
        c = self.cal_m[plot - 1]
        pct = self.moisture[plot - 1] + random.uniform(-0.5, 0.5)
        return c["dry_v"] - (c["dry_v"] - c["wet_v"]) * pct / 100

    def tank_distance_cm(self):
        self._step()
        full, empty = self.cal_t["distance_full_cm"], self.cal_t["distance_empty_cm"]
        frac = self.tank_liters / self.tank_capacity
        return empty - (empty - full) * frac + random.uniform(-0.2, 0.2)

    def flow_pulses(self):
        self._step()
        return int(self._pulses)
