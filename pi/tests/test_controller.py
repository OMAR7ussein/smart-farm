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
        self.m = [16.0] * 6        # moisture % per plot
        self.rise_per_l = 0.0      # % the open plot gains per liter (0 = the sensor never rises)
        self.m_fail = set()        # plots whose moisture sensor doesn't answer
        self.log = []

    def set_valve(self, p, on):
        self.valves[p - 1] = on
        self.log.append(("valve", p, on))

    def set_pump(self, on):
        assert not on or any(self.valves), "pump on with all valves closed"
        self.pump = on
        self.log.append(("pump", on))

    def moisture_voltage(self, p):
        if p in self.m_fail:
            return None
        return 2.20 - 1.25 * self.m[p - 1] / 100  # inverse of the default calibration

    def tank_distance_cm(self):
        return self.dist

    def flow_pulses(self):
        if self.pump and self.flowing:
            self.pulses += 45  # 0.1 L per read
            for i, v in enumerate(self.valves):
                if v:
                    self.m[i] += 0.1 * self.rise_per_l
        return self.pulses


def make(settings=None, **irr):
    cfg = _merge(DEFAULTS, {"irrigation": {"valve_lead_s": 0, "no_flow_timeout_s": 0.3, **irr}})
    hw = Fake()
    events = []
    import datetime
    c = Controller(cfg, hw, settings or {}, lambda: datetime.datetime.now(), lambda k, p: events.append((k, p)))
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


# ---------------------------------------------------------------- automatic mode (pulse cycles)
AUTO = {"pulse_liters": 0.2, "soak_min": 0.0005, "max_pulses": 10, "max_cycle_liters": 2.0,
        "plots": [{"plot": 1, "mode": "auto", "start_below_pct": 35, "target_pct": 55}]}


def auto(**over):
    c, hw, ev = make({**AUTO, **over})
    hw.m[0] = 30.0
    c.read_sensors()
    return c, hw, ev


def run_cycles(c, limit=3000):
    for _ in range(limit):
        c.read_sensors()
        c.tick()
        if c.active is None and not c.queue and not c.cycles:
            return
        time.sleep(0.002)
    raise AssertionError("cycle did not finish")


def cycle_done(events):
    return [p for k, p in events if k == "event" and p["type"] == "run_cycle_finished"]


def test_auto_cycle_pulses_until_target():
    c, hw, ev = auto()
    hw.rise_per_l = 40  # 0.2 L pulse -> +8 %
    c.check_auto()
    assert 1 in c.cycles
    run_cycles(c)
    cy = cycle_done(ev)[-1]
    assert (cy["result"], cy["reason"]) == ("done", "target_reached")
    pulses = finished(ev)
    # each pulse adds >= 8 % (the fake meter can overshoot a little): 30 % -> 55 % in 3 or 4 pulses
    assert cy["pulses"] == len(pulses) in (3, 4)
    assert abs(cy["liters"] - sum(p["liters"] for p in pulses)) < 0.001
    assert cy["moisture_start"] == 30.0 and cy["moisture_end"] >= 55 and cy["trigger"] == "auto"
    assert [p["meta"]["pulse"] for p in pulses] == list(range(1, len(pulses) + 1))
    assert all(p["source"] == "auto" and p["meta"]["cycle_id"] == cy["cycle_id"] and p["target_liters"] == 0.2 for p in pulses)
    assert not any(k == "alert" for k, p in ev)
    assert not hw.pump and not any(hw.valves)


def test_moisture_not_rising_fails_with_alert():
    c, hw, ev = auto()
    hw.rise_per_l = 0  # sensor out of the soil
    c.check_auto()
    run_cycles(c)
    cy = cycle_done(ev)[-1]
    assert (cy["result"], cy["reason"], cy["pulses"]) == ("failed", "moisture_not_rising", 3)
    alert = [p for k, p in ev if k == "alert"][-1]
    assert (alert["kind"], alert["reason"], alert["run_id"]) == ("irrigation_failed", "moisture_not_rising", cy["cycle_id"])


def test_max_pulses_stops_the_cycle():
    c, hw, ev = auto(max_pulses=3)
    hw.rise_per_l = 10  # +2 % per pulse: rising, but too slowly
    c.check_auto()
    run_cycles(c)
    cy = cycle_done(ev)[-1]
    assert (cy["result"], cy["reason"], cy["pulses"]) == ("stopped_early", "max_pulses", 3)
    assert any(k == "alert" and p["kind"] == "irrigation_stopped_early" and p["reason"] == "max_pulses" for k, p in ev)


def test_max_liters_per_cycle_caps_the_last_pulse():
    c, hw, ev = auto(max_cycle_liters=0.5)
    hw.rise_per_l = 10
    c.check_auto()
    run_cycles(c)
    cy = cycle_done(ev)[-1]
    assert (cy["result"], cy["reason"]) == ("stopped_early", "max_liters")
    targets = [p["target_liters"] for p in finished(ev)]
    assert targets[0] == 0.2 and all(t <= 0.2 for t in targets)
    # no pulse asks for more than what is left of the 0.5 L
    delivered = 0.0
    for p in finished(ev):
        assert p["target_liters"] <= round(0.5 - delivered, 3) + 1e-9
        delivered += p["liters"]


def test_sensor_failure_during_soak_fails_the_cycle():
    c, hw, ev = auto()
    c.check_auto()
    for _ in range(200):
        c.tick(); time.sleep(0.002)
        if c.cycles[1].soak_until is not None:
            break
    hw.m_fail.add(1)
    run_cycles(c)
    assert (cycle_done(ev)[-1]["result"], cycle_done(ev)[-1]["reason"]) == ("failed", "sensor_fault")


def test_no_flow_pulse_ends_the_cycle():
    c, hw, ev = auto()
    hw.flowing = False
    c.check_auto()
    run_cycles(c)
    assert (cycle_done(ev)[-1]["result"], cycle_done(ev)[-1]["reason"]) == ("failed", "no_flow")
    # one alert, from the failed pulse
    assert [p["kind"] for k, p in ev if k == "alert"] == ["irrigation_failed"]


def test_other_plots_and_schedules_run_while_a_plot_soaks():
    c, hw, ev = auto(soak_min=0.01)  # 0.6 s soak
    hw.rise_per_l = 40
    c.check_auto()
    for _ in range(200):
        c.tick(); time.sleep(0.002)
        if c.cycles[1].soak_until is not None:
            break
    # plot 1 is soaking: busy for manual starts, but the pump is free for other plots and schedules
    assert c.request(Run(plot=1, source="manual", liters=0.2)) == (False, "already_queued")
    assert c.request(Run(plot=2, source="schedule", liters=0.2, schedule_id="s1", occurrence="s1@a")) == (True, None)
    # wait for plot 2's run itself, not a fixed number of ticks: on a busy machine plot 1's 0.6 s soak
    # can end meanwhile, and its next pulse then queues behind plot 2 (one pump)
    for _ in range(2000):
        c.tick(); time.sleep(0.002)
        if any(f["plot"] == 2 for f in finished(ev)):
            break
    assert finished(ev)[-1]["plot"] == 2 and 1 in c.cycles
    run_cycles(c)
    assert cycle_done(ev)[-1]["reason"] == "target_reached"


def test_auto_now_and_its_refusals():
    c, hw, ev = make({**AUTO, "plots": AUTO["plots"] + [{"plot": 2, "mode": "manual"}]})
    hw.m[0] = 40.0  # above start_below (35): no automatic start ...
    c.read_sensors()
    c.check_auto()
    assert not c.cycles
    assert c.start_cycle(1, "auto_now", cmd_id="c1") == (True, None)  # ... but auto_now waters to 55 now
    assert c.start_cycle(1, "auto_now") == (False, "already_queued")
    assert c.start_cycle(2, "auto_now") == (False, "not_auto")
    assert c.start_cycle(9, "auto_now") == (False, "bad_plot")
    hw.rise_per_l = 40
    run_cycles(c)
    cy = cycle_done(ev)[-1]
    assert cy["trigger"] == "auto_now" and cy["cmd_id"] == "c1" and cy["reason"] == "target_reached"
    assert finished(ev)[0]["cmd_id"] == "c1" and finished(ev)[1]["cmd_id"] is None  # first pulse answers the command
    hw.m[0] = 60.0
    c.read_sensors()
    assert c.start_cycle(1, "auto_now") == (False, "at_target")
    hw.m_fail.add(1)
    c.read_sensors()
    assert c.start_cycle(1, "auto_now") == (False, "no_moisture")


def test_stop_during_soak_ends_the_cycle_and_starts_the_cooldown():
    c, hw, ev = auto()
    hw.rise_per_l = 5
    c.check_auto()
    for _ in range(200):
        c.tick(); time.sleep(0.002)
        if c.cycles[1].soak_until is not None:
            break
    c.stop(1)
    cy = cycle_done(ev)[-1]
    assert (cy["result"], cy["reason"], cy["pulses"]) == ("stopped_early", "user_stop", 1)
    assert not c.cycles
    c.check_auto()  # still dry, but in the cooldown
    assert not c.cycles and not c.queue


def test_stop_while_a_pulse_runs_counts_its_water():
    c, hw, ev = auto()
    c.check_auto()
    c.tick(); c.tick(); c.tick()
    assert c.active and c.active.meta["cycle_id"]
    c.stop(1)
    cy = cycle_done(ev)[-1]
    assert (cy["result"], cy["reason"]) == ("stopped_early", "user_stop") and cy["liters"] > 0
    assert len(cycle_done(ev)) == 1


def test_old_config_threshold_is_still_understood():
    c, hw, ev = make({"plots": [{"plot": 1, "mode": "auto", "threshold_pct": 40, "auto_liters": 0.5}]})
    assert (c.plot_cfg[1]["start_below_pct"], c.plot_cfg[1]["target_pct"]) == (40, 55)


def test_cooldown_survives_a_restart():
    saved = {}
    c, hw, ev = make({**AUTO, "auto_cooldown_min": 30})
    c._save_last_auto = saved.update  # what App stores in SQLite
    hw.m[0] = 30.0
    hw.rise_per_l = 40
    c.read_sensors()
    c.check_auto()
    run_cycles(c)
    assert cycle_done(ev)[-1]["reason"] == "target_reached" and "1" in saved

    def restarted(cooldown_min):
        cfg = _merge(DEFAULTS, {"irrigation": {"valve_lead_s": 0, "no_flow_timeout_s": 0.3}})
        hw2 = Fake()
        hw2.m[0] = 20.0  # dry again
        import datetime
        c2 = Controller(cfg, hw2, {**AUTO, "auto_cooldown_min": cooldown_min}, lambda: datetime.datetime.now(),
                        lambda k, p: None, last_auto=dict(saved))
        c2.read_sensors()
        c2.check_auto()
        return c2

    assert not restarted(30).cycles      # within 30 min of the last cycle: still waiting after the restart
    assert 1 in restarted(0).cycles       # no cooldown: starts at once
