"""Run on the laptop without any hardware:  python simulator.py [config.yaml] [--speed 10] [--fail-flow]
Uses the same app logic and MQTT topics as the real Pi; only the hardware layer is simulated."""
import argparse
import logging

from smartfarm.app import App
from smartfarm.config import load
from smartfarm.hardware.sim import SimHardware

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("config", nargs="?", default="config.yaml")
    ap.add_argument("--speed", type=float, help="make soil dry / tank refill N times faster")
    ap.add_argument("--fail-flow", action="store_true", help="simulate a broken flow sensor (runs should fail)")
    a = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    cfg = load(a.config)
    if a.speed:
        cfg["simulator"]["speed"] = a.speed
    cfg["storage"]["db_file"] = cfg["storage"]["db_file"].replace(".db", "_sim.db")
    hw = SimHardware(cfg)
    hw.fail_flow = a.fail_flow
    App(cfg, hw, simulated=True).run()
