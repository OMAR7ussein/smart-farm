"""Load config.yaml (hardware, calibration, broker) and merge with defaults."""
from __future__ import annotations

import copy
from pathlib import Path

import yaml

DEFAULTS = {
    "device": {"id": "dev-001", "secret": "change-me", "timezone": "Africa/Cairo"},
    "mqtt": {
        "host": "localhost",
        "port": 1883,
        "tls": False,
        "ca_file": None,
        "keepalive": 30,
        "topic_prefix": "sf",
    },
    "storage": {"db_file": "data/smartfarm.db"},
    "intervals": {"telemetry_s": 10, "heartbeat_s": 30, "schedule_check_s": 5, "auto_check_s": 30},
    # Default irrigation settings; the server overrides them through the retained "config" topic.
    "irrigation": {
        "max_run_s": 300,          # hard limit for any single run
        "min_tank_pct": 10,        # don't start / stop if tank goes below this
        "no_flow_timeout_s": 15,   # fail the run if no water flows after this time
        "min_flow_lpm": 0.2,
        "valve_lead_s": 0.5,       # open valve this long before the pump
        "schedule_grace_min": 10,  # run a schedule up to N minutes late (e.g. after a reboot)
        "auto_cooldown_min": 30,   # after an auto cycle ends, don't start another on that plot for N minutes
        # Automatic mode: water in pulses until target_pct (the server sends the first four per farm)
        "pulse_liters": 0.2,       # water per pulse
        "soak_min": 3,             # wait after each pulse before reading the moisture again
        "max_pulses": 10,          # per cycle
        "max_cycle_liters": 2.0,   # per cycle
        "not_rising_pulses": 3,    # fail the cycle if the moisture rose less than min_rise_pct
        "min_rise_pct": 1.0,       #   over this many pulses (sensor out of the soil / broken pipe)
    },
    "plots": 6,
    "hardware": {
        "relay_active_low": True,   # most relay boards switch ON when the input is LOW
        "valve_pins": [17, 27, 22, 23, 24, 25],  # BCM numbers, plot 1..6
        "pump_pin": 5,
        "flow_pin": 6,
        "ultrasonic": {"trigger_pin": 16, "echo_pin": 26},
        # (i2c address, channel) for plot 1..6
        "moisture_channels": [[0x48, 0], [0x48, 1], [0x48, 2], [0x48, 3], [0x49, 0], [0x49, 1]],
    },
    "calibration": {
        # Capacitive sensor voltage in dry air and in water, per plot. MEASURE with tools/calibrate_moisture.py
        "moisture": [{"dry_v": 2.20, "wet_v": 0.95} for _ in range(6)],
        "flow_pulses_per_liter": 450.0,  # YF-S201 nominal; MEASURE with tools/test_flow.py
        "tank": {"distance_full_cm": 4.0, "distance_empty_cm": 22.0},  # sensor -> water surface
    },
    "simulator": {"speed": 1.0, "flow_lpm": 1.8, "tank_liters": 3.0, "dry_rate_pct_per_min": 0.5,
                  "soak_s": 60},  # watering reaches the moisture sensor over ~1 simulated minute
}


def _merge(base: dict, override: dict) -> dict:
    out = copy.deepcopy(base)
    for k, v in (override or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _merge(out[k], v)
        else:
            out[k] = v
    return out


def load(path: str | Path) -> dict:
    p = Path(path)
    user = yaml.safe_load(p.read_text(encoding="utf-8")) if p.exists() else {}
    cfg = _merge(DEFAULTS, user or {})
    n = cfg["plots"]
    hw = cfg["hardware"]
    if len(hw["valve_pins"]) < n or len(hw["moisture_channels"]) < n or len(cfg["calibration"]["moisture"]) < n:
        raise ValueError(f"config: valve_pins, moisture_channels and calibration.moisture need {n} entries")
    return cfg
