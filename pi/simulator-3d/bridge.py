"""Link between the running simulator (App + SimHardware) and the 3D page.

state()   what the page shows: what physically happens (valves, pump, water, tank, soil) from the
          simulated hardware, plus what the Pi logic reports (readings, current run, auto cycles, online).
command() the page's test controls. Every one acts on the simulated hardware (or, for "network",
          on the Pi's MQTT connection), never on the Pi logic itself, so the Pi and the website react
          exactly as they would with the real device.
"""
from __future__ import annotations

import logging
import socket
import threading

log = logging.getLogger("sim3d")

SPEEDS = (1, 10, 60)
SIMPLE_FAULTS = {"no_water": "fail_flow", "flow_sensor": "flow_sensor_dead", "pump": "pump_fail",
                 "tank_sensor": "tank_sensor_dead"}


class CommandError(ValueError):
    """A malformed or unknown command from the page (its code is sent back)."""


def _r(v, n=2):
    return None if v is None else round(float(v), n)


class Bridge:
    def __init__(self, app, hw):
        self.app = app
        self.hw = hw
        self.n = hw.plots
        self.network_down = False
        self._net_lock = threading.Lock()

    # ------------------------------------------------------------------ state
    def _snapshot(self) -> dict:
        # The Pi loop changes its dicts while we read them from another thread: retry on the rare clash.
        for _ in range(5):
            try:
                return self.app.ctrl.snapshot()
            except RuntimeError:
                continue
        return {}

    def state(self) -> dict:
        hw = self.hw.state()
        snap = self._snapshot()
        reported = {p["plot"]: p for p in snap.get("plots", [])}
        irr = self.app.ctrl.irr
        active = snap.get("active_run")
        return {
            "type": "state",
            "online": self.app.connected.is_set(),
            "network_down": self.network_down,
            "speed": hw["speed"],
            "pump": hw["pump"],
            "flow_lpm": _r(hw["flow_lpm"]),                       # really flowing
            "flow_reported_lpm": _r(snap.get("flow_lpm")),        # what the flow meter tells the Pi
            "tank": {"liters": _r(hw["tank_liters"], 3), "capacity": hw["tank_capacity"],
                     "reported_pct": _r(snap.get("tank_pct"), 1)},
            "plots": [{"plot": i + 1, "valve": hw["valves"][i], "moisture": _r(hw["moisture"][i], 1),
                       "reported": _r(reported.get(i + 1, {}).get("moisture_pct"), 1),
                       "mode": reported.get(i + 1, {}).get("mode")} for i in range(self.n)],
            "run": None if not active else {"plot": active["plot"], "source": active["source"],
                                            "liters": _r(active["liters"], 3)},
            "cycles": [{"plot": c["plot"], "pulses": c["pulses"], "max_pulses": int(irr["max_pulses"]),
                        "phase": c["phase"], "soak_left_s": c["soak_left_s"], "target_pct": c["target_pct"]}
                       for c in snap.get("cycles", [])],
            "faults": hw["faults"],
        }

    # ------------------------------------------------------------------ commands
    def command(self, msg) -> None:
        if not isinstance(msg, dict):
            raise CommandError("bad_message")
        kind = msg.get("type")
        if kind == "moisture":
            self.hw.set_moisture(self._plot(msg), self._number(msg, "pct", 5, 95))
        elif kind == "tank":
            self.hw.set_tank(self._number(msg, "fraction", 0, 1))
        elif kind == "fault":
            name, on = msg.get("name"), msg.get("on")
            if not isinstance(on, bool):
                raise CommandError("bad_on")
            if name == "moisture":
                self.hw.moisture_dead[self._plot(msg) - 1] = on
            elif name in SIMPLE_FAULTS:
                setattr(self.hw, SIMPLE_FAULTS[name], on)
            else:
                raise CommandError("unknown_fault")
            log.info("[sim3d] fault %s%s %s", name, f" plot {msg.get('plot')}" if name == "moisture" else "",
                     "ON" if on else "off")
        elif kind == "speed":
            if msg.get("value") not in SPEEDS:
                raise CommandError("bad_speed")
            self.hw.set_speed(msg["value"])
        elif kind == "network":
            if not isinstance(msg.get("up"), bool):
                raise CommandError("bad_up")
            self.set_network(msg["up"])
        else:
            raise CommandError("unknown_type")

    def _plot(self, msg) -> int:
        p = msg.get("plot")
        if not isinstance(p, int) or isinstance(p, bool) or not 1 <= p <= self.n:
            raise CommandError("bad_plot")
        return p

    @staticmethod
    def _number(msg, key, lo, hi) -> float:
        v = msg.get(key)
        if not isinstance(v, (int, float)) or isinstance(v, bool) or not lo <= v <= hi:
            raise CommandError(f"bad_{key}")
        return float(v)

    # ------------------------------------------------------------------ network fault
    def set_network(self, up: bool) -> None:
        """Network down = the Pi's connection drops without a goodbye, like a pulled cable: the broker
        publishes the Pi's "offline (lost)" will, the Pi keeps working and stores what it would send.
        Network up = the Pi reconnects and sends what it stored, as after a real outage."""
        with self._net_lock:
            c = self.app.client
            if not up and not self.network_down:
                self.network_down = True
                c.loop_stop()                      # no automatic reconnect while "unplugged"
                self.app.connected.clear()         # the Pi buffers from now on
                sock = c.socket()
                if sock is not None:
                    try:
                        sock.shutdown(socket.SHUT_RDWR)
                    except OSError:
                        pass
                    sock.close()
                log.warning("[sim3d] network DOWN")
            elif up and self.network_down:
                self.network_down = False
                try:
                    c.reconnect()
                except OSError as e:               # broker unreachable: the loop keeps retrying
                    log.warning("[sim3d] reconnect failed (%s), retrying", e)
                c.loop_start()
                log.warning("[sim3d] network UP")
