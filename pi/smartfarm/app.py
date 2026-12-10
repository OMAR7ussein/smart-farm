"""Main application: MQTT link + periodic loops around the Controller. Same code for real Pi and simulator."""
from __future__ import annotations

import json
import logging
import signal
import ssl
import threading
import time
from datetime import datetime, timedelta
from queue import Empty, Queue
from zoneinfo import ZoneInfo

import paho.mqtt.client as mqtt

from . import scheduler
from .controller import Controller, Run
from .storage import Storage

log = logging.getLogger("smartfarm")
VERSION = "1.1.0"


class App:
    def __init__(self, cfg: dict, hw, simulated: bool = False):
        self.cfg = cfg
        self.hw = hw
        self.simulated = simulated
        self.tz = ZoneInfo(cfg["device"]["timezone"])
        self.dev = cfg["device"]["id"]
        self.base = f"{cfg['mqtt']['topic_prefix']}/{self.dev}"
        self.store = Storage(cfg["storage"]["db_file"])
        self.inbox: Queue = Queue()
        self.connected = threading.Event()
        self.running = True
        self.schedules = self.store.get("schedules", [])
        self.ctrl = Controller(cfg, hw, self.store.get("settings", {}), self.now, self.publish,
                               save_cycles=lambda cycles: self.store.put("cycles", cycles),
                               last_auto=self.store.get("last_auto", {}),
                               save_last_auto=lambda d: self.store.put("last_auto", d))
        self.client = self._make_client()

    def now(self) -> datetime:
        return datetime.now(self.tz)

    # ================================================================== MQTT
    def _make_client(self):
        m = self.cfg["mqtt"]
        c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=self.dev, clean_session=False)
        c.username_pw_set(self.dev, self.cfg["device"]["secret"])
        if m["tls"]:
            c.tls_set(ca_certs=m.get("ca_file"), tls_version=ssl.PROTOCOL_TLS_CLIENT)
        c.will_set(f"{self.base}/status", json.dumps({"state": "offline", "reason": "lost"}), qos=1, retain=True)
        c.reconnect_delay_set(min_delay=1, max_delay=60)
        c.on_connect = self._on_connect
        c.on_disconnect = self._on_disconnect
        c.on_message = self._on_message
        return c

    def _on_connect(self, client, userdata, flags, reason_code, properties):
        if reason_code.is_failure:
            log.error("MQTT connect refused: %s", reason_code)
            return
        log.info("MQTT connected")
        for sub in ("cmd", "config", "schedules"):
            client.subscribe(f"{self.base}/{sub}", qos=1)
        self.connected.set()
        self._status("online")
        threading.Thread(target=self._flush_outbox, daemon=True).start()

    def _on_disconnect(self, client, userdata, flags, reason_code, properties):
        self.connected.clear()
        log.warning("MQTT disconnected (%s) — buffering locally", reason_code)

    def _on_message(self, client, userdata, msg):
        try:
            data = json.loads(msg.payload.decode("utf-8") or "null")
        except (UnicodeDecodeError, json.JSONDecodeError):
            log.warning("bad JSON on %s", msg.topic)
            return
        self.inbox.put((msg.topic.rsplit("/", 1)[-1], data))  # handled in the main thread

    def publish(self, kind: str, payload: dict, qos: int = 1, retain: bool = False):
        payload = {"device_id": self.dev, "ts": self.now().isoformat(timespec="seconds"), **payload}
        topic = f"{self.base}/{kind}"
        if self.connected.is_set():
            info = self.client.publish(topic, json.dumps(payload), qos=qos, retain=retain)
            if info.rc == mqtt.MQTT_ERR_SUCCESS:
                return
        if not retain:
            self.store.queue(topic, payload, qos)  # sent later, in order

    def _flush_outbox(self):
        while self.connected.is_set():
            rows = self.store.peek()
            if not rows:
                return
            done = []
            for rid, topic, payload, qos in rows:
                info = self.client.publish(topic, payload, qos=qos)
                try:
                    info.wait_for_publish(timeout=5)
                except (RuntimeError, ValueError):
                    break
                if not info.is_published():
                    break
                done.append(rid)
            self.store.ack(done)
            if len(done) < len(rows):
                return
            log.info("sent %d buffered messages", len(done))

    def _status(self, state):
        self.publish("status", {"state": state, "version": VERSION, "simulated": self.simulated,
                                "plots": self.ctrl.n}, retain=True)

    # ================================================================== incoming
    def _handle(self, kind: str, data):
        if kind == "config":
            self.store.put("settings", data or {})
            self.ctrl.apply_settings(data)
            log.info("settings updated")
        elif kind == "schedules":
            self.schedules = data if isinstance(data, list) else []
            self.store.put("schedules", self.schedules)
            log.info("%d schedules loaded", len(self.schedules))
        elif kind == "cmd":
            self._command(data or {})

    def _command(self, c: dict):
        cid, typ = c.get("cmd_id"), c.get("type")
        ok, err = True, None
        try:
            if typ == "start":
                plot = int(c["plot"])
                liters = c.get("liters")
                dur = c.get("duration_s")
                if liters is not None and not 0 < float(liters) <= 100:
                    raise ValueError("bad_liters")
                if dur is not None and not 1 <= float(dur) <= self.ctrl.irr["max_run_s"]:
                    raise ValueError("bad_duration")
                run = Run(plot=plot, source="timed" if dur else "manual",
                          liters=None if liters is None else float(liters),
                          duration_s=None if dur is None else float(dur), cmd_id=cid, meta=c.get("meta") or {})
                ok, err = self.ctrl.request(run)
            elif typ == "auto_now":
                ok, err = self.ctrl.start_cycle(int(c["plot"]), "auto_now", cmd_id=cid, meta=c.get("meta") or {})
            elif typ == "stop":
                self.ctrl.stop(int(c["plot"]))
            elif typ == "stop_all":
                self.ctrl.stop(None)
            elif typ == "sync":
                self._status("online")
                self._telemetry()
            else:
                ok, err = False, "unknown_type"
        except (KeyError, TypeError, ValueError) as e:
            ok, err = False, str(e) or "bad_command"
        self.publish("ack", {"cmd_id": cid, "type": typ, "ok": ok, "error": err})

    # ================================================================== loops
    def _telemetry(self):
        self.publish("telemetry", self.ctrl.snapshot(), qos=0)

    def _check_schedules(self):
        grace = self.ctrl.irr["schedule_grace_min"]
        for s, key, at in scheduler.due(self.schedules, self.now(), grace, self.store.was_fired):
            self.store.mark_fired(key, self.now().isoformat())
            run = Run(plot=int(s["plot"]), source="schedule", liters=float(s["liters"]),
                      schedule_id=s["id"], occurrence=key)
            ok, err = self.ctrl.request(run)
            if not ok and err == "already_queued":
                # Only the same occurrence already waiting/running gets here (a busy plot just queues it).
                log.debug("schedule %s occurrence %s already queued", s["id"], key)

    def _report_missed(self):
        last = self.store.get("last_alive")
        if not last:
            return
        since = datetime.fromisoformat(last)
        grace = self.ctrl.irr["schedule_grace_min"]
        for s, key, at in scheduler.missed(self.schedules, since, self.now(), grace, self.store.was_fired):
            self.store.mark_fired(key, self.now().isoformat())
            self.ctrl._finish(Run(plot=int(s["plot"]), source="schedule", liters=float(s["liters"]),
                                  schedule_id=s["id"], occurrence=key), "skipped", "missed_device_off")

    def _report_lost_cycles(self):
        """Auto cycles that were running when the device stopped (power cut, crash) end as stopped_early."""
        for cy in self.store.get("cycles", []):
            self.ctrl.mark_cycle_ended(int(cy["plot"]))  # its cooldown starts now
            self.publish("event", {"type": "run_cycle_finished", **cy, "moisture_end": None, "result": "stopped_early",
                                   "reason": "device_restart", "ended_at": self.now().isoformat(timespec="seconds")})
        self.store.put("cycles", [])

    def run(self):
        m = self.cfg["mqtt"]
        self.client.connect_async(m["host"], m["port"], keepalive=m["keepalive"])
        self.client.loop_start()
        signal.signal(signal.SIGINT, lambda *_: self.shutdown())
        signal.signal(signal.SIGTERM, lambda *_: self.shutdown())

        iv = self.cfg["intervals"]
        self.ctrl.read_sensors()
        self._report_missed()
        self._report_lost_cycles()
        nxt = {"tele": 0.0, "hb": 0.0, "sched": 0.0, "auto": 5.0, "sense": 0.0}
        log.info("Smart Farm %s started (%s) device=%s", VERSION, "SIMULATOR" if self.simulated else "real Pi", self.dev)
        while self.running:
            t = time.monotonic()
            try:
                while True:
                    self._handle(*self.inbox.get_nowait())
            except Empty:
                pass
            if t >= nxt["sense"]:
                self.ctrl.read_sensors(); nxt["sense"] = t + 2
            if t >= nxt["sched"]:
                self._check_schedules(); nxt["sched"] = t + iv["schedule_check_s"]
            if t >= nxt["auto"]:
                self.ctrl.check_auto(); nxt["auto"] = t + iv["auto_check_s"]
            self.ctrl.tick()
            if t >= nxt["tele"]:
                self._telemetry(); nxt["tele"] = t + iv["telemetry_s"]
            if t >= nxt["hb"]:
                self.store.put("last_alive", self.now().isoformat())
                self.publish("heartbeat", {"uptime_s": int(t)}, qos=0)
                nxt["hb"] = t + iv["heartbeat_s"]
            time.sleep(0.2)
        self._cleanup()

    def shutdown(self):
        self.running = False

    def _cleanup(self):
        log.info("stopping: closing all valves and the pump")
        if self.ctrl.active:
            self.ctrl.stop(None, reason="device_shutdown")
        self.hw.close()
        self.store.put("last_alive", self.now().isoformat())
        if self.connected.is_set():
            self.client.publish(f"{self.base}/status", json.dumps({"device_id": self.dev, "state": "offline", "reason": "shutdown"}), qos=1, retain=True).wait_for_publish(3)
        self.client.loop_stop()
        self.client.disconnect()
