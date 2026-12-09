"""Run on the real Raspberry Pi:  python3 main.py [config.yaml]"""
import logging
import sys

from smartfarm.app import App
from smartfarm.config import load
from smartfarm.hardware.real import RealHardware

if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    cfg = load(sys.argv[1] if len(sys.argv) > 1 else "config.yaml")
    App(cfg, RealHardware(cfg), simulated=False).run()
