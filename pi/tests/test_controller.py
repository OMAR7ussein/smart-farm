"""Controller safety logic against a fake hardware with a controllable clock-free flow."""
import time

from smartfarm.config import DEFAULTS, _merge
from smartfarm.controller import Controller, Run
from smartfarm.hardware.base import Hardware


class Fake(Hardware):
    def __init__(self):
        self.plots = 6
        self.valves = [False] * 6
        self.pump = False
        self.pulses = 0
        self.dist = 5.0
        self.flowing = True
        self.log = []

    def set_valve(self, p, on):
        self.valves[p - 1] = on
        self.log.append(("valve", p, on))

    def set_pump(self, on):
        assert not on or any(self.valves), "pump on with all valves closed"
        self.pump = on
        self.log.append(("pump", on))

    def moisture_voltage(self, p):
        return 2.0

    def tank_distance_cm(self):
        return self.dist

    def flow_pulses(self):
        if self.pump and self.flowing:
            self.pulses += 45  # 0.1 L per read
        return self.pulses


def make(**irr):
    cfg = _merge(DEFAULTS, {"irrigation": {"valve_lead_s": 0, "no_flow_timeout_s": 0.3, **irr}})
    hw = Fake()
    events = []
    import datetime
    c = Controller(cfg, hw, {}, lambda: datetime.datetime.now(), lambda k, p: events.append((k, p)))
    c.read_sensors()
    hw.log.clear()
    return c, hw, events


def run_until_idle(c, limit=500):
    for _ in range(limit):
        c.tick()
        if c.active is None and not c.queue:
            return
        time.sleep(0.005)
    raise AssertionError("did not finish")


def finished(events):
    return [p for k, p in events if k == "event" and p["type"] == "run_finished"]


def test_liters_done_and_order():
    c, hw, ev = make()
    c.request(Run(plot=2, source="manual", liters=0.5))
    run_until_idle(c)
    r = finished(ev)[-1]
    assert r["result"] == "done" and r["liters"] >= 0.5
    assert hw.log[0] == ("valve", 2, True) and hw.log[1] == ("pump", True)
    assert hw.log[-2] == ("pump", False) and hw.log[-1] == ("valve", 2, False)


def test_no_flow_fails_with_alert():
    c, hw, ev = make()
    hw.flowing = False
    c.request(Run(plot=1, source="schedule", liters=1))
    run_until_idle(c)
    assert finished(ev)[-1]["result"] == "failed"
    assert any(k == "alert" and p["kind"] == "irrigation_failed" for k, p in ev)
    assert not hw.pump and not any(hw.valves)


def test_tank_empty_skips():
    c, hw, ev = make()
    hw.dist = 21.9  # almost empty
    c.read_sensors()
    c.request(Run(plot=1, source="schedule", liters=1))
    run_until_idle(c)
    assert finished(ev)[-1]["result"] == "skipped" and finished(ev)[-1]["reason"] == "tank_empty"


def test_one_at_a_time_and_stop():
    c, hw, ev = make()
    c.request(Run(plot=1, source="manual"))
    c.request(Run(plot=2, source="manual", liters=0.2))
    c.tick(); c.tick()
    assert sum(hw.valves) == 1
    c.stop(1)
    run_until_idle(c)
    res = {p["plot"]: p["result"] for p in finished(ev)}
    assert res == {1: "stopped_early", 2: "done"}


def test_max_duration():
    c, hw, ev = make(max_run_s=0.2)
    c.request(Run(plot=3, source="schedule", liters=1000))
    run_until_idle(c)
    assert finished(ev)[-1]["reason"] == "max_duration"


def test_schedule_waits_for_busy_plot_then_runs():
    c, hw, ev = make()
    assert c.request(Run(plot=1, source="manual", liters=0.2)) == (True, None)
    # A schedule that fires while the plot is busy queues instead of being skipped ...
    assert c.request(Run(plot=1, source="schedule", liters=0.2, schedule_id="s1", occurrence="s1@a")) == (True, None)
    # ... and so does an overlapping schedule on the same plot.
    assert c.request(Run(plot=1, source="schedule", liters=0.2, schedule_id="s2", occurrence="s2@a")) == (True, None)
    run_until_idle(c)
    done = finished(ev)
    assert [(p["source"], p["schedule_id"], p["result"]) for p in done] == [
        ("manual", None, "done"), ("schedule", "s1", "done"), ("schedule", "s2", "done")]
    assert sum(hw.valves) == 0 and not hw.pump


def test_manual_and_auto_still_refused_on_busy_plot():
    c, hw, ev = make()
    c.request(Run(plot=1, source="schedule", liters=0.2, schedule_id="s1", occurrence="s1@a"))
    assert c.request(Run(plot=1, source="manual")) == (False, "already_queued")
    assert c.request(Run(plot=1, source="auto", liters=0.2)) == (False, "already_queued")
    assert c.request(Run(plot=2, source="manual", liters=0.2)) == (True, None)


def test_same_schedule_occurrence_is_not_queued_twice():
    c, hw, ev = make()
    run = lambda: Run(plot=1, source="schedule", liters=0.2, schedule_id="s1", occurrence="s1@a")
    assert c.request(run()) == (True, None)
    c.tick()  # now active
    assert c.request(run()) == (False, "already_queued")


def test_stop_plot_keeps_waiting_schedule_runs():
    c, hw, ev = make()
    c.request(Run(plot=1, source="manual"))                      # until stop
    c.request(Run(plot=1, source="schedule", liters=0.2, schedule_id="s1", occurrence="s1@a"))
    c.tick(); c.tick()
    c.stop(1)                                                     # user stops the manual run
    run_until_idle(c)
    res = [(p["source"], p["result"], p["reason"]) for p in finished(ev)]
    assert res == [("manual", "stopped_early", "user_stop"), ("schedule", "done", None)]


def test_stop_all_cancels_waiting_schedule_runs():
    c, hw, ev = make()
    c.request(Run(plot=1, source="manual"))
    c.request(Run(plot=1, source="schedule", liters=0.2, schedule_id="s1", occurrence="s1@a"))
    c.tick(); c.tick()
    c.stop(None)
    res = [(p["source"], p["result"], p["reason"]) for p in finished(ev)]
    assert ("schedule", "skipped", "cancelled") in res and ("manual", "stopped_early", "user_stop") in res
    assert c.active is None and not c.queue and not hw.pump and not any(hw.valves)
