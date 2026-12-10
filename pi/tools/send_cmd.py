"""Talk to the device over MQTT without the website (for testing). Examples:
  python tools/send_cmd.py start 2 --liters 0.5
  python tools/send_cmd.py start 3 --duration 30
  python tools/send_cmd.py stop 2
  python tools/send_cmd.py stop_all
  python tools/send_cmd.py schedule 1 06:30 0.5 --repeat daily
  python tools/send_cmd.py auto 2 35 55       (plot 2 automatic: start below 35 %, water up to 55 %)
  python tools/send_cmd.py auto_now 2         (water plot 2 up to its target now)
  python tools/send_cmd.py watch            (print everything the device publishes)
With the broker ACL (deploy/acl) only the server account may send commands / settings and read what
the device reports, so pass it:  --user server --password <server MQTT password>.
The device's own account (the default) works only on a broker without that ACL."""
import argparse
import json
import uuid
from datetime import date

import paho.mqtt.client as mqtt
from _common import CFG

ap = argparse.ArgumentParser()
ap.add_argument("action", choices=["start", "stop", "stop_all", "schedule", "auto", "auto_now", "watch"])
ap.add_argument("args", nargs="*")
ap.add_argument("--liters", type=float)
ap.add_argument("--duration", type=float)
ap.add_argument("--repeat", default="once", choices=["once", "daily", "weekly"])
ap.add_argument("--weekdays", default="", help="for weekly: 0=Sun..6=Sat, e.g. 0,2,4")
ap.add_argument("--user", default=None, help="MQTT user (server account), default = device id")
ap.add_argument("--password", default=None)
a = ap.parse_args([x for x in __import__("sys").argv[1:] if not x.endswith(".yaml")])

m, dev = CFG["mqtt"], CFG["device"]
base = f"{m['topic_prefix']}/{dev['id']}"
c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
c.username_pw_set(a.user or dev["id"], a.password or dev["secret"])
if m["tls"]:
    c.tls_set(ca_certs=m.get("ca_file"))
c.connect(m["host"], m["port"])
if a.action != "watch":
    c.loop_start()

if a.action == "watch":
    c.on_message = lambda cl, u, msg: print(msg.topic, msg.payload.decode())
    c.subscribe(f"{base}/#")
    c.loop_forever()

if a.action == "schedule":
    plot, t, liters = int(a.args[0]), a.args[1], float(a.args[2])
    s = {"id": uuid.uuid4().hex[:8], "plot": plot, "time": t, "liters": liters, "repeat": a.repeat,
         "date": date.today().isoformat(), "weekdays": [int(x) for x in a.weekdays.split(",") if x], "paused": False}
    c.publish(f"{base}/schedules", json.dumps([s]), qos=1, retain=True).wait_for_publish()
    print("schedule set (replaces all schedules):", s)
elif a.action == "auto":  # auto <plot> <start_below_pct> <target_pct>
    plot, below, target = int(a.args[0]), float(a.args[1]), float(a.args[2])
    cfg = {"plots": [{"plot": plot, "mode": "auto", "start_below_pct": below, "target_pct": target}]}
    c.publish(f"{base}/config", json.dumps(cfg), qos=1, retain=True).wait_for_publish()
    print("config sent:", cfg)
else:
    cmd = {"cmd_id": uuid.uuid4().hex[:8], "type": a.action}
    if a.args:
        cmd["plot"] = int(a.args[0])
    if a.liters is not None:
        cmd["liters"] = a.liters
    if a.duration is not None:
        cmd["duration_s"] = a.duration
    c.publish(f"{base}/cmd", json.dumps(cmd), qos=1).wait_for_publish()
    print("sent:", cmd)
c.disconnect()
c.loop_stop()
