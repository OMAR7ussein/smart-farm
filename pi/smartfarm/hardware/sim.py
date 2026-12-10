"""Simulated hardware for testing on a laptop: soil dries slowly, gets wet when its valve runs,
water flows only when the pump AND at least one valve are on, and the tank empties as water flows.
Water soaks in gradually: the moisture reading rises over ~soak_s (simulated seconds) after watering,
like a real sensor a few cm below the surface, so the automatic mode's soak-and-check logic is exercised.

Faults and test controls (used by the 3D simulator, simulator-3d/run.py) act here only, so the Pi logic
and the website react exactly as they would to the real hardware:
  fail_flow          no water flows at all (blocked pipe / dry pump)
  flow_sensor_dead   water flows but the flow meter gives no pulses
  pump_fail          the pump does nothing when switched on
  moisture_dead[i]   that plot's sensor gives no reading
  tank_sensor_dead   the ultrasonic tank sensor gives no reading
  auto_refill        refill the tank by itself when it is almost empty (off in the 3D simulator)"""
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
        self.fail_flow = False  # set True to simulate a clogged pipe: no water flows
        self.flow_sensor_dead = False
        self.pump_fail = False
        self.moisture_dead = [False] * self.plots
        self.tank_sensor_dead = False
        self.auto_refill = True
        self.flow_lpm_now = 0.0  # water really flowing right now (L/min, simulated time)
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
            flowing = self._flowing(open_valves)
            self.flow_lpm_now = self.flow_lpm if flowing else 0.0
            if flowing:
                liters = min(self.tank_liters, self.flow_lpm * dt / 60)
                self.tank_liters -= liters
                if not self.flow_sensor_dead:
                    self._pulses += liters * self.ppl
                for i in open_valves:
                    # ~1 liter brings a dry maquette tray up by ~40 % (reaching the sensor gradually)
                    self.soaking[i] += 40 * liters / len(open_valves)
            if self.auto_refill and self.tank_liters <= 0.05 * self.tank_capacity and not self.pump:
                log.info("[sim] tank refilled")
                self.tank_liters = self.tank_capacity

    def _flowing(self, open_valves) -> bool:
        return bool(self.pump and open_valves and self.tank_liters > 0 and not self.fail_flow and not self.pump_fail)

    # test controls (3D simulator)
    def set_moisture(self, plot, pct):
        self._step()
        with self._lock:
            self.moisture[plot - 1] = min(95.0, max(5.0, float(pct)))
            self.soaking[plot - 1] = 0.0

    def set_tank(self, fraction):
        self._step()
        with self._lock:
            self.tank_liters = self.tank_capacity * min(1.0, max(0.0, float(fraction)))

    def set_speed(self, speed):
        self._step()  # time so far counts at the old speed
        with self._lock:
            self.speed = float(speed)

    def state(self) -> dict:
        """What is physically happening (not what the sensors report)."""
        self._step()
        with self._lock:
            return {"valves": list(self.valves), "pump": self.pump, "flow_lpm": self.flow_lpm_now,
                    "tank_liters": self.tank_liters, "tank_capacity": self.tank_capacity,
                    "moisture": list(self.moisture), "speed": self.speed,
                    "faults": {"no_water": self.fail_flow, "flow_sensor": self.flow_sensor_dead, "pump": self.pump_fail,
                               "tank_sensor": self.tank_sensor_dead, "moisture": list(self.moisture_dead)},
                    "auto_refill": self.auto_refill}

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
        if self.moisture_dead[plot - 1]:
            return None
        c = self.cal_m[plot - 1]
        pct = self.moisture[plot - 1] + random.uniform(-0.5, 0.5)
        return c["dry_v"] - (c["dry_v"] - c["wet_v"]) * pct / 100

    def tank_distance_cm(self):
        self._step()
        if self.tank_sensor_dead:
            return None
        full, empty = self.cal_t["distance_full_cm"], self.cal_t["distance_empty_cm"]
        frac = self.tank_liters / self.tank_capacity
        return empty - (empty - full) * frac + random.uniform(-0.2, 0.2)

    def flow_pulses(self):
        self._step()
        return int(self._pulses)
