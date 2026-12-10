"""3D simulator: the simulated hardware's faults / test controls, and the bridge to the 3D page."""
import copy
import sys
import threading
from pathlib import Path

import pytest

from smartfarm.config import DEFAULTS
from smartfarm.hardware.sim import SimHardware

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "simulator-3d"))
from bridge import Bridge, CommandError  # noqa: E402


def make_hw():
    hw = SimHardware(copy.deepcopy(DEFAULTS))
    hw.auto_refill = False
    return hw


def advance(hw, seconds):
    """Lets `seconds` of simulated time pass (at speed 1)."""
    hw._t -= seconds / hw.speed


def water(hw, plot=1, seconds=20):
    hw.set_valve(plot, True)
    hw.set_pump(True)
    advance(hw, seconds)
    hw._step()
    hw.set_pump(False)
    hw.set_valve(plot, False)


# ---------------------------------------------------------------- hardware faults
def test_dead_moisture_sensor_gives_no_reading_only_on_its_plot():
    hw = make_hw()
    hw.moisture_dead[1] = True
    assert hw.moisture_voltage(2) is None
    assert hw.moisture_voltage(1) is not None


def test_dead_tank_sensor_gives_no_reading():
    hw = make_hw()
    hw.tank_sensor_dead = True
    assert hw.tank_distance_cm() is None


def test_normal_flow_counts_pulses_and_empties_the_tank():
    hw = make_hw()
    water(hw)
    assert hw.flow_pulses() > 0
    assert hw.tank_liters < hw.tank_capacity


def test_dead_flow_sensor_water_flows_but_no_pulses():
    hw = make_hw()
    hw.flow_sensor_dead = True
    water(hw)
    assert hw.flow_pulses() == 0
    assert hw.tank_liters < hw.tank_capacity      # the water really went out
    assert hw.soaking[0] > 0                       # and into the plot


@pytest.mark.parametrize("fault", ["pump_fail", "fail_flow"])
def test_pump_failure_or_no_water_nothing_flows(fault):
    hw = make_hw()
    setattr(hw, fault, True)
    water(hw)
    assert hw.flow_pulses() == 0
    assert hw.tank_liters == hw.tank_capacity
    assert hw.state()["flow_lpm"] == 0


def test_flow_now_while_water_runs():
    hw = make_hw()
    hw.set_valve(3, True)
    hw.set_pump(True)
    advance(hw, 1)
    assert hw.state()["flow_lpm"] == hw.flow_lpm


def test_empty_tank_stays_empty_without_auto_refill():
    hw = make_hw()
    hw.set_tank(0)
    advance(hw, 600)
    hw._step()
    assert hw.tank_liters == 0
    hw.auto_refill = True                           # the plain simulator.py behaviour
    hw._step()
    assert hw.tank_liters == hw.tank_capacity


def test_controls_are_clamped():
    hw = make_hw()
    hw.set_moisture(2, 150)
    hw.set_tank(2)
    assert hw.moisture[1] == pytest.approx(95.0, abs=1e-3) and hw.tank_liters == hw.tank_capacity
    hw.set_moisture(2, -3)
    assert hw.moisture[1] == pytest.approx(5.0, abs=1e-3)


def test_speed_makes_soil_dry_faster():
    slow, fast = make_hw(), make_hw()
    for hw in (slow, fast):
        hw.set_moisture(1, 60)
    fast.set_speed(60)
    advance(slow, 60)
    fast._t -= 60  # the same real minute
    slow._step(); fast._step()
    assert 60 - fast.moisture[0] > 50 * (60 - slow.moisture[0])


# ---------------------------------------------------------------- bridge
class FakeClient:
    def __init__(self):
        self.calls = []

    def loop_stop(self): self.calls.append("loop_stop")
    def loop_start(self): self.calls.append("loop_start")
    def reconnect(self): self.calls.append("reconnect")
    def socket(self): return None


class FakeCtrl:
    irr = {"max_pulses": 10}

    def snapshot(self):
        return {"plots": [{"plot": p, "moisture_pct": 40.0, "mode": "auto"} for p in range(1, 7)],
                "tank_pct": 90.0, "flow_lpm": 1.8,
                "active_run": {"run_id": "r1", "plot": 2, "source": "auto", "liters": 0.1234},
                "cycles": [{"cycle_id": "c1", "plot": 2, "pulses": 1, "liters": 0.2, "target_pct": 55,
                            "phase": "soak", "soak_left_s": 120}]}


class FakeApp:
    def __init__(self):
        self.ctrl = FakeCtrl()
        self.connected = threading.Event()
        self.connected.set()
        self.client = FakeClient()


def make_bridge():
    hw = make_hw()
    return Bridge(FakeApp(), hw), hw


def test_state_has_what_the_page_shows():
    b, _ = make_bridge()
    s = b.state()
    assert s["type"] == "state" and s["online"] is True and s["network_down"] is False
    assert len(s["plots"]) == 6 and s["plots"][0]["reported"] == 40.0
    assert s["run"] == {"plot": 2, "source": "auto", "liters": 0.123}
    assert s["cycles"][0] == {"plot": 2, "pulses": 1, "max_pulses": 10, "phase": "soak", "soak_left_s": 120,
                              "target_pct": 55}
    assert set(s["faults"]) == {"no_water", "flow_sensor", "pump", "tank_sensor", "moisture"}


def test_commands_act_on_the_hardware():
    b, hw = make_bridge()
    b.command({"type": "moisture", "plot": 3, "pct": 70})
    b.command({"type": "tank", "fraction": 0.5})
    b.command({"type": "fault", "name": "moisture", "plot": 4, "on": True})
    b.command({"type": "fault", "name": "pump", "on": True})
    b.command({"type": "speed", "value": 10})
    assert hw.moisture[2] == pytest.approx(70, abs=1e-3)
    assert hw.tank_liters == pytest.approx(hw.tank_capacity / 2)
    assert hw.moisture_dead == [False, False, False, True, False, False]
    assert hw.pump_fail is True and hw.speed == 10


@pytest.mark.parametrize("msg,code", [
    ("nope", "bad_message"),
    ({"type": "launch"}, "unknown_type"),
    ({"type": "moisture", "plot": 7, "pct": 50}, "bad_plot"),
    ({"type": "moisture", "plot": True, "pct": 50}, "bad_plot"),
    ({"type": "moisture", "plot": 1, "pct": "50"}, "bad_pct"),
    ({"type": "tank", "fraction": 1.5}, "bad_fraction"),
    ({"type": "fault", "name": "valve", "on": True}, "unknown_fault"),
    ({"type": "fault", "name": "pump", "on": 1}, "bad_on"),
    ({"type": "speed", "value": 5}, "bad_speed"),
    ({"type": "network", "up": "no"}, "bad_up"),
])
def test_bad_commands_are_refused(msg, code):
    b, _ = make_bridge()
    with pytest.raises(CommandError, match=code):
        b.command(msg)


def test_network_down_then_up():
    b, _ = make_bridge()
    b.command({"type": "network", "up": False})
    assert b.network_down and not b.app.connected.is_set()   # the Pi buffers from now on
    b.command({"type": "network", "up": False})              # twice: no-op
    assert b.app.client.calls == ["loop_stop"]
    b.command({"type": "network", "up": True})
    assert not b.network_down and b.app.client.calls == ["loop_stop", "reconnect", "loop_start"]
