"""Irrigation engine: one run at a time (single pump + single flow meter), with safety checks.

Run sources: manual (until stop / liters), timed (duration), auto (pulses of an auto cycle), schedule.
Results: done | stopped_early | failed | skipped  (+ reason, + liters actually delivered).

Automatic mode works in cycles: when a plot's moisture drops below start_below_pct (or on an
"auto_now" command) a cycle waters it in small pulses (pulse_liters), waits soak_min for the water
to soak in, reads the moisture again and repeats until it reaches target_pct. Each pulse is a normal
run in the queue, so other plots and schedules use the pump while this plot soaks. A cycle stops at
max_pulses / max_cycle_liters, on a failed pulse (no flow, tank empty …), a failed moisture sensor,
or when the moisture doesn't rise over several pulses.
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


@dataclass
class Cycle:
    plot: int
    trigger: str                     # auto (moisture below start_below_pct) | auto_now (command)
    target: float                    # target_pct when the cycle started
    m_start: float                   # moisture when it started
    cmd_id: str | None = None
    meta: dict = field(default_factory=dict)
    id: str = field(default_factory=lambda: uuid.uuid4().hex[:12])
    pulses: int = 0                  # pulses that ran
    liters: float = 0.0
    readings: list = field(default_factory=list)  # moisture at the start and after each soak
    soak_until: float | None = None  # monotonic; None while a pulse waits / runs
    stopping: str | None = None      # stop reason while its pulse is being stopped
    started_at: str = ""

    def info(self) -> dict:
        return {"cycle_id": self.id, "plot": self.plot, "trigger": self.trigger, "cmd_id": self.cmd_id,
                "meta": self.meta, "target_pct": self.target, "moisture_start": self.m_start,
                "started_at": self.started_at}


class Controller:
    def __init__(self, cfg: dict, hw: Hardware, settings: dict, now_fn, emit, save_cycles=None,
                 last_auto: dict | None = None, save_last_auto=None):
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
        # plot -> wall-clock time (epoch s) its last auto cycle ended; kept in SQLite (see App) so the
        # cooldown survives a restart.
        self._last_auto: dict[int, float] = {int(p): float(t) for p, t in (last_auto or {}).items()}
        self._save_last_auto = save_last_auto or (lambda d: None)
        self._alerted: set[str] = set()
        self.cycles: dict[int, Cycle] = {}  # plot -> its running auto cycle
        self._save = save_cycles or (lambda cycles: None)  # keeps them across a restart (see App)
        self.apply_settings(settings)
        hw.all_off()

    # ------------------------------------------------------------------ settings
    def apply_settings(self, s: dict | None):
        base = dict(self.cfg["irrigation"])
        s = s or {}
        for k in ("max_run_s", "min_tank_pct", "no_flow_timeout_s", "auto_cooldown_min", "schedule_grace_min",
                  "pulse_liters", "soak_min", "max_pulses", "max_cycle_liters"):
            if k in s and s[k] is not None:
                base[k] = s[k]
        self.irr = base
        plots = {p: {"enabled": True, "mode": "manual", "start_below_pct": 35, "target_pct": 55}
                 for p in range(1, self.n + 1)}
        for ps in s.get("plots", []):
            p = int(ps.get("plot", 0))
            if 1 <= p <= self.n:
                plots[p].update({k: v for k, v in ps.items() if k != "plot" and v is not None})
                if "start_below_pct" not in ps and ps.get("threshold_pct") is not None:  # config from before v1.1
                    plots[p]["start_below_pct"] = ps["threshold_pct"]
        for pc in plots.values():
            if pc["target_pct"] <= pc["start_below_pct"]:
                pc["target_pct"] = min(95, pc["start_below_pct"] + 20)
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
        """A run running or waiting, or an auto cycle (also while it soaks)."""
        return bool((self.active and self.active.plot == plot) or any(r.plot == plot for r in self.queue)
                    or plot in self.cycles)

    def stop(self, plot: int | None = None, reason="user_stop"):
        """stop(plot): ends the plot's active run and auto cycle and cancels its queued manual/auto runs;
        queued schedule runs of that plot stay and start next. stop(None) (stop_all / shutdown) cancels everything."""
        for cy in self.cycles.values():
            if plot is None or cy.plot == plot:
                cy.stopping = reason
        for r in [r for r in self.queue if plot is None or (r.plot == plot and r.source != "schedule")]:
            self.queue.remove(r)
            self._finish(r, "skipped", "cancelled")
        if self.active and (plot is None or self.active.plot == plot):
            self._end_active("stopped_early", reason)
        for cy in [cy for cy in self.cycles.values() if plot is None or cy.plot == plot]:
            self._end_cycle(cy, "stopped_early", reason)  # cycles that were soaking

    # ------------------------------------------------------------------ main tick (call often, e.g. every 0.2 s)
    def tick(self):
        now = time.monotonic()
        self._check_cycles(now)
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
        """Starts a cycle for every auto plot whose moisture is below start_below_pct (after the cooldown)."""
        now = time.time()
        cool = self.irr["auto_cooldown_min"] * 60
        for p, pc in self.plot_cfg.items():
            m = self.moisture[p - 1]
            if pc["mode"] != "auto" or not pc["enabled"] or m is None:
                continue
            if m < pc["start_below_pct"] and not self.busy_plot(p) and now - self._last_auto.get(p, -1e9) >= cool:
                self.start_cycle(p, "auto")

    def start_cycle(self, plot: int, trigger: str = "auto_now", cmd_id=None, meta=None) -> tuple[bool, str | None]:
        """Waters the plot up to its target_pct now (auto_now command) or because it got dry (check_auto)."""
        if not 1 <= plot <= self.n:
            return False, "bad_plot"
        pc = self.plot_cfg[plot]
        if not pc["enabled"]:
            return False, "plot_disabled"
        if pc["mode"] != "auto":
            return False, "not_auto"
        if self.busy_plot(plot):
            return False, "already_queued"
        m = self.moisture[plot - 1]
        if m is None:
            return False, "no_moisture"
        if m >= pc["target_pct"]:
            return False, "at_target"
        cy = Cycle(plot=plot, trigger=trigger, target=float(pc["target_pct"]), m_start=m, cmd_id=cmd_id,
                   meta=meta or {}, readings=[m], started_at=self.now().isoformat(timespec="seconds"))
        self.cycles[plot] = cy
        self._queue_pulse(cy, cmd_id)
        self._save_cycles()
        log.info("auto cycle %s started plot %s (%s): %.1f%% -> %.0f%%", cy.id, plot, trigger, m, cy.target)
        return True, None

    def _queue_pulse(self, cy: Cycle, cmd_id=None):
        liters = min(float(self.irr["pulse_liters"]), float(self.irr["max_cycle_liters"]) - cy.liters)
        cy.soak_until = None
        self.queue.append(Run(plot=cy.plot, source="auto", liters=round(liters, 3), cmd_id=cmd_id,
                              meta={**cy.meta, "cycle_id": cy.id, "pulse": cy.pulses + 1, "trigger": cy.trigger,
                                    "target_pct": cy.target, "moisture": self.moisture[cy.plot - 1]}))

    def _pulse_finished(self, r: Run, result, reason, liters):
        cy = self.cycles.get(r.plot)
        if cy is None or cy.id != r.meta.get("cycle_id"):
            return
        if liters > 0 or result == "done":
            cy.pulses += 1
        cy.liters = round(cy.liters + liters, 3)
        if cy.stopping:
            self._end_cycle(cy, "stopped_early", cy.stopping)
        elif result != "done":
            # The pulse already raised its own alert (no flow, tank empty …).
            self._end_cycle(cy, "failed" if result == "failed" else "stopped_early", reason)
        else:
            cy.soak_until = time.monotonic() + float(self.irr["soak_min"]) * 60
            self._save_cycles()

    def _check_cycles(self, now: float):
        """After each soak: target reached? safety limits? otherwise the next pulse."""
        irr = self.irr
        for cy in list(self.cycles.values()):
            if cy.soak_until is None or now < cy.soak_until:
                continue
            pc = self.plot_cfg[cy.plot]
            m = self.moisture[cy.plot - 1]
            if not pc["enabled"]:
                self._end_cycle(cy, "stopped_early", "plot_disabled")
            elif pc["mode"] != "auto":
                self._end_cycle(cy, "stopped_early", "mode_changed")
            elif m is None:
                self._end_cycle(cy, "failed", "sensor_fault", alert=True)
            else:
                cy.readings.append(m)
                n = int(irr["not_rising_pulses"])
                if m >= cy.target:
                    self._end_cycle(cy, "done", "target_reached")
                elif cy.pulses >= int(irr["max_pulses"]):
                    self._end_cycle(cy, "stopped_early", "max_pulses", alert=True)
                elif cy.liters >= float(irr["max_cycle_liters"]) - 0.01:
                    self._end_cycle(cy, "stopped_early", "max_liters", alert=True)
                elif len(cy.readings) > n and m - cy.readings[-1 - n] < float(irr["min_rise_pct"]):
                    self._end_cycle(cy, "failed", "moisture_not_rising", alert=True)
                elif not self.tank_ok():
                    self._end_cycle(cy, "stopped_early", "tank_empty")  # tank_low was already raised
                else:
                    self._queue_pulse(cy)

    def _end_cycle(self, cy: Cycle, result, reason, alert=False):
        if self.cycles.get(cy.plot) is not cy:
            return
        del self.cycles[cy.plot]
        self.mark_cycle_ended(cy.plot)  # the cooldown starts when the cycle ends
        self._save_cycles()
        m = self.moisture[cy.plot - 1]
        self.emit("event", {"type": "run_cycle_finished", **cy.info(), "pulses": cy.pulses, "liters": round(cy.liters, 3),
                            "moisture_end": m, "result": result, "reason": reason,
                            "ended_at": self.now().isoformat(timespec="seconds")})
        log.info("auto cycle %s plot %s -> %s %s (%d pulses, %.2f L, %s%% -> %s%%)", cy.id, cy.plot, result,
                 reason, cy.pulses, cy.liters, cy.m_start, m)
        if alert:
            self.emit("alert", {"kind": "irrigation_" + result, "plot": cy.plot, "run_id": cy.id, "reason": reason,
                                "message": f"Automatic irrigation of plot {cy.plot} {result.replace('_', ' ')} ({reason})"})

    def mark_cycle_ended(self, plot: int):
        self._last_auto[plot] = time.time()
        self._save_last_auto({str(p): t for p, t in self._last_auto.items()})

    def _save_cycles(self):
        self._save([{**cy.info(), "pulses": cy.pulses, "liters": cy.liters} for cy in self.cycles.values()])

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
        if r.meta.get("cycle_id"):
            self._pulse_finished(r, result, reason, liters)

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
            "cycles": [{"cycle_id": cy.id, "plot": cy.plot, "pulses": cy.pulses, "liters": round(cy.liters, 3),
                        "target_pct": cy.target, "phase": "pulse" if cy.soak_until is None else "soak",
                        "soak_left_s": None if cy.soak_until is None else max(0, round(cy.soak_until - time.monotonic()))}
                       for cy in self.cycles.values()],
        }
