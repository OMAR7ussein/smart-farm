"""Irrigation engine: one run at a time (single pump + single flow meter), with safety checks.

Run sources: manual (until stop / liters), timed (duration), auto (moisture below threshold), schedule.
Results: done | stopped_early | failed | skipped  (+ reason, + liters actually delivered).
"""
from __future__ import annotations

import itertools
import logging
import time
import uuid
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime

from .hardware.base import Hardware

log = logging.getLogger(__name__)


@dataclass
class Run:
    plot: int
    source: str                      # manual | timed | auto | schedule
    liters: float | None = None      # stop when this much water has flowed
    duration_s: float | None = None  # stop after this time (timed mode)
    schedule_id: str | None = None
    occurrence: str | None = None    # schedule occurrence key
    cmd_id: str | None = None
    meta: dict = field(default_factory=dict)  # passed through untouched (e.g. user_id for the audit log)
    id: str = field(default_factory=lambda: uuid.uuid4().hex[:12])
    # runtime
    phase: str = "queued"            # queued | lead | running
    t0: float = 0.0
    pump_t0: float = 0.0
    p0: int = 0
    last_pulse_t: float = 0.0
    last_pulses: int = 0
    started_at: str | None = None


class Controller:
    def __init__(self, cfg: dict, hw: Hardware, settings: dict, now_fn, emit):
        self.cfg = cfg
        self.hw = hw
        self.n = cfg["plots"]
        self.cal = cfg["calibration"]
        self.now = now_fn            # -> aware datetime (local tz)
        self.emit = emit             # emit(kind, payload) kind: event | alert
        self.queue: deque[Run] = deque()
        self.active: Run | None = None
        self.moisture: list[float | None] = [None] * self.n
        self.raw_v: list[float | None] = [None] * self.n
        self.tank_pct: float | None = None
        self.tank_level_cm: float | None = None
        self.flow_lpm = 0.0
        self._flow_ref = (time.monotonic(), hw.flow_pulses())
        self._last_auto: dict[int, float] = {}
        self._alerted: set[str] = set()
        self.apply_settings(settings)
        hw.all_off()

    # ------------------------------------------------------------------ settings
    def apply_settings(self, s: dict | None):
        base = dict(self.cfg["irrigation"])
        s = s or {}
        for k in ("max_run_s", "min_tank_pct", "no_flow_timeout_s", "auto_cooldown_min", "schedule_grace_min"):
            if k in s and s[k] is not None:
                base[k] = s[k]
        self.irr = base
        plots = {p: {"enabled": True, "mode": "manual", "threshold_pct": 35, "auto_liters": base["auto_default_liters"]}
                 for p in range(1, self.n + 1)}
        for ps in s.get("plots", []):
            p = int(ps.get("plot", 0))
            if 1 <= p <= self.n:
                plots[p].update({k: v for k, v in ps.items() if k != "plot" and v is not None})
        self.plot_cfg = plots

    # ------------------------------------------------------------------ sensors
    def read_sensors(self):
        for p in range(1, self.n + 1):
            v = self.hw.moisture_voltage(p)
            self.raw_v[p - 1] = v
            if v is None:
                self.moisture[p - 1] = None
                self._alert_once(f"moisture_fail_{p}", "sensor_fault", f"Moisture sensor of plot {p} not responding", plot=p)
                continue
            self._clear(f"moisture_fail_{p}")
            c = self.cal["moisture"][p - 1]
            pct = (c["dry_v"] - v) / (c["dry_v"] - c["wet_v"]) * 100
            self.moisture[p - 1] = round(min(100.0, max(0.0, pct)), 1)

        d = self.hw.tank_distance_cm()
        t = self.cal["tank"]
        if d is None:
            self.tank_pct = self.tank_level_cm = None
            self._alert_once("tank_fail", "sensor_fault", "Tank level sensor not responding")
        else:
            self._clear("tank_fail")
            full, empty = t["distance_full_cm"], t["distance_empty_cm"]
            self.tank_level_cm = round(max(0.0, empty - d), 1)
            self.tank_pct = round(min(100.0, max(0.0, (empty - d) / (empty - full) * 100)), 1)
            if self.tank_pct < self.irr["min_tank_pct"]:
                self._alert_once("tank_low", "tank_low", f"Tank level low ({self.tank_pct}%)")
            elif self.tank_pct > self.irr["min_tank_pct"] + 5:
                self._clear("tank_low")

        now = time.monotonic()
        t0, p0 = self._flow_ref
        p = self.hw.flow_pulses()
        if now - t0 >= 2:
            self.flow_lpm = round((p - p0) / self.cal["flow_pulses_per_liter"] / ((now - t0) / 60), 2)
            self._flow_ref = (now, p)

    def tank_ok(self) -> bool:
        return self.tank_pct is None or self.tank_pct >= self.irr["min_tank_pct"]  # unknown level -> don't block, alert is raised

    # ------------------------------------------------------------------ queue API
    def request(self, run: Run) -> tuple[bool, str | None]:
        if not 1 <= run.plot <= self.n:
            return False, "bad_plot"
        if not self.plot_cfg[run.plot]["enabled"]:
            self._finish(run, "skipped", "plot_disabled")
            return False, "plot_disabled"
        if run.schedule_id is not None and self._has_occurrence(run):
            return False, "already_queued"  # the same schedule occurrence is already waiting or running
        # Manual / timed / auto runs are refused while the plot already has a run. Schedule runs wait
        # their turn instead, so overlapping schedules (or one that fires during a manual run) run one after the other.
        if run.source != "schedule" and self.busy_plot(run.plot):
            return False, "already_queued"
        self.queue.append(run)
        return True, None

    def _has_occurrence(self, run: Run) -> bool:
        runs = ([self.active] if self.active else []) + list(self.queue)
        return any(r.schedule_id == run.schedule_id and r.occurrence == run.occurrence for r in runs)

    def busy_plot(self, plot: int) -> bool:
        return (self.active and self.active.plot == plot) or any(r.plot == plot for r in self.queue)

    def stop(self, plot: int | None = None, reason="user_stop"):
        """stop(plot): ends the plot's active run and cancels its queued manual/auto runs; queued
        schedule runs of that plot stay and start next. stop(None) (stop_all / shutdown) cancels everything."""
        for r in [r for r in self.queue if plot is None or (r.plot == plot and r.source != "schedule")]:
            self.queue.remove(r)
            self._finish(r, "skipped", "cancelled")
        if self.active and (plot is None or self.active.plot == plot):
            self._end_active("stopped_early", reason)

    # ------------------------------------------------------------------ main tick (call often, e.g. every 0.2 s)
    def tick(self):
        now = time.monotonic()
        r = self.active
        if r is None:
            if not self.queue:
                return
            r = self.queue.popleft()
            if not self.tank_ok():
                self._finish(r, "skipped", "tank_empty")
                return
            if not self.plot_cfg[r.plot]["enabled"]:
                self._finish(r, "skipped", "plot_disabled")
                return
            self.active = r
            r.phase, r.t0 = "lead", now
            r.started_at = self.now().isoformat(timespec="seconds")
            self.hw.set_valve(r.plot, True)  # valve first, pump never runs against closed valves
            self.emit("event", {"type": "run_started", **self._run_info(r)})
            log.info("run %s started plot %s (%s)", r.id, r.plot, r.source)
            return

        if r.phase == "lead":
            if now - r.t0 >= self.irr["valve_lead_s"]:
                r.p0 = r.last_pulses = self.hw.flow_pulses()
                r.pump_t0 = r.last_pulse_t = now
                r.phase = "running"
                self.hw.set_pump(True)
            return

        pulses = self.hw.flow_pulses()
        if pulses != r.last_pulses:
            r.last_pulses, r.last_pulse_t = pulses, now
        liters = (pulses - r.p0) / self.cal["flow_pulses_per_liter"]
        elapsed = now - r.pump_t0

        if r.liters is not None and liters >= r.liters:
            self._end_active("done")
        elif r.duration_s is not None and elapsed >= r.duration_s:
            self._end_active("done")
        elif now - r.last_pulse_t >= self.irr["no_flow_timeout_s"]:
            self._end_active("failed", "no_flow")
        elif not self.tank_ok():
            self._end_active("stopped_early", "tank_empty")
        elif elapsed >= self.irr["max_run_s"]:
            self._end_active("stopped_early" if (r.liters or r.duration_s) else "done", "max_duration")

    # ------------------------------------------------------------------ automatic mode
    def check_auto(self):
        now = time.monotonic()
        cool = self.irr["auto_cooldown_min"] * 60
        for p, pc in self.plot_cfg.items():
            m = self.moisture[p - 1]
            if pc["mode"] != "auto" or not pc["enabled"] or m is None:
                continue
            if m < pc["threshold_pct"] and not self.busy_plot(p) and now - self._last_auto.get(p, -1e9) >= cool:
                self._last_auto[p] = now
                self.request(Run(plot=p, source="auto", liters=float(pc["auto_liters"]), meta={"moisture": m}))

    # ------------------------------------------------------------------ helpers
    def delivered(self) -> float:
        r = self.active
        if not r or r.phase != "running":
            return 0.0
        return round((self.hw.flow_pulses() - r.p0) / self.cal["flow_pulses_per_liter"], 3)

    def _end_active(self, result, reason=None):
        r = self.active
        liters = self.delivered()
        self.hw.set_pump(False)
        time.sleep(0.2)  # let pressure drop before closing the valve
        self.hw.set_valve(r.plot, False)
        self.active = None
        self._finish(r, result, reason, liters)

    def _finish(self, r: Run, result, reason=None, liters=0.0):
        payload = {"type": "run_finished", **self._run_info(r), "result": result, "reason": reason,
                   "liters": round(liters, 3), "ended_at": self.now().isoformat(timespec="seconds")}
        self.emit("event", payload)
        log.info("run %s plot %s -> %s %s (%.2f L)", r.id, r.plot, result, reason or "", liters)
        if result != "done" and reason != "cancelled":
            self.emit("alert", {"kind": "irrigation_" + result, "plot": r.plot, "run_id": r.id,
                                "schedule_id": r.schedule_id, "reason": reason,
                                "message": f"Irrigation of plot {r.plot} {result.replace('_', ' ')} ({reason})"})

    @staticmethod
    def _run_info(r: Run) -> dict:
        return {"run_id": r.id, "plot": r.plot, "source": r.source, "target_liters": r.liters,
                "duration_s": r.duration_s, "schedule_id": r.schedule_id, "occurrence": r.occurrence,
                "cmd_id": r.cmd_id, "meta": r.meta, "started_at": r.started_at}

    def _alert_once(self, key, kind, message, **extra):
        if key not in self._alerted:
            self._alerted.add(key)
            self.emit("alert", {"kind": kind, "message": message, **extra})

    def _clear(self, key):
        self._alerted.discard(key)

    def snapshot(self) -> dict:
        return {
            "plots": [{"plot": p, "moisture_pct": self.moisture[p - 1], "raw_v": None if self.raw_v[p - 1] is None else round(self.raw_v[p - 1], 3),
                       "valve": bool(self.active and self.active.plot == p), "mode": self.plot_cfg[p]["mode"]}
                      for p in range(1, self.n + 1)],
            "tank_pct": self.tank_pct, "tank_level_cm": self.tank_level_cm, "flow_lpm": self.flow_lpm,
            "pump": bool(self.active and self.active.phase == "running"),
            "active_run": None if not self.active else {"run_id": self.active.id, "plot": self.active.plot,
                                                        "source": self.active.source, "liters": self.delivered()},
            "queued": [{"plot": r.plot, "source": r.source} for r in self.queue],
        }
