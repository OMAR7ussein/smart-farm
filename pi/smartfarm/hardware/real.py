"""Real Raspberry Pi hardware: 2x ADS1115 (I2C), relays (GPIO), YF-S201 flow sensor, HC-SR04 ultrasonic.

Wiring notes:
- ADS1115 #1 ADDR->GND = 0x48 (plots 1-4), ADS1115 #2 ADDR->VDD = 0x49 (plots 5-6). Power them and the soil
  sensors from 3.3 V so the outputs never exceed the ADC range.
- HC-SR04 ECHO and the flow sensor signal are 5 V: put a voltage divider (e.g. 1 kΩ / 2 kΩ) before the Pi GPIO.
- Relay boards are usually active-LOW (hardware.relay_active_low: true). For those, add
  `gpio=5,17,22,23,24,25,27=op,dh` to /boot/firmware/config.txt so the relays stay OFF from power-on until
  this service starts (use `dl` instead of `dh` for an active-HIGH board; change the list if the pins change).
"""
from __future__ import annotations

import logging
import threading

from .base import Hardware

log = logging.getLogger(__name__)


class RealHardware(Hardware):
    def __init__(self, cfg: dict):
        from gpiozero import DigitalInputDevice, DistanceSensor, OutputDevice  # imported here so the simulator needs no GPIO libs

        hw = cfg["hardware"]
        self.plots = cfg["plots"]
        active_high = not hw["relay_active_low"]
        self._valves = [OutputDevice(pin, active_high=active_high, initial_value=False) for pin in hw["valve_pins"][: self.plots]]
        self._pump = OutputDevice(hw["pump_pin"], active_high=active_high, initial_value=False)

        self._pulses = 0
        self._lock = threading.Lock()
        self._flow = DigitalInputDevice(hw["flow_pin"], pull_up=True)
        self._flow.when_activated = self._on_pulse

        us = hw["ultrasonic"]
        self._sonar = DistanceSensor(echo=us["echo_pin"], trigger=us["trigger_pin"], max_distance=1.0, queue_len=5)

        self._channels = self._init_adcs(hw["moisture_channels"][: self.plots])

    # ------------------------------------------------------------------ ADC
    @staticmethod
    def _init_adcs(channels):
        import board
        import busio
        import adafruit_ads1x15.ads1115 as ADS
        from adafruit_ads1x15.analog_in import AnalogIn

        i2c = busio.I2C(board.SCL, board.SDA)
        adcs = {}
        out = []
        for addr, ch in channels:
            if addr not in adcs:
                adcs[addr] = ADS.ADS1115(i2c, address=addr)
                adcs[addr].gain = 1  # ±4.096 V range
            pin = getattr(ADS, f"P{ch}", ch)  # older lib: ADS.P0..P3, newer: int channel
            out.append(AnalogIn(adcs[addr], pin))
        return out

    # ------------------------------------------------------------------ outputs
    def set_valve(self, plot: int, on: bool) -> None:
        self._valves[plot - 1].value = on

    def set_pump(self, on: bool) -> None:
        self._pump.value = on

    # ------------------------------------------------------------------ inputs
    def _on_pulse(self):
        with self._lock:
            self._pulses += 1

    def flow_pulses(self) -> int:
        with self._lock:
            return self._pulses

    def moisture_voltage(self, plot: int) -> float | None:
        try:
            return float(self._channels[plot - 1].voltage)
        except Exception as e:  # I2C glitch
            log.warning("moisture read failed plot %s: %s", plot, e)
            return None

    def tank_distance_cm(self) -> float | None:
        try:
            d = self._sonar.distance * 100.0
            return None if d <= 0 or d >= 99.5 else d  # 100 cm = out of range
        except Exception as e:
            log.warning("ultrasonic read failed: %s", e)
            return None

    def close(self) -> None:
        # Drive every relay OFF and keep driving it: the valve/pump outputs are deliberately NOT closed.
        # Releasing a pin can turn it into an input with a pull-down (LOW), which switches an active-LOW
        # relay ON. When the process exits, Raspberry Pi OS kernels keep a released output at its last level
        # (pinctrl_bcm2835 persist_gpio_outputs) — the bench test checks it with `pinctrl get`.
        # /boot/firmware/config.txt covers the time from power-on until the service starts.
        # See "اختبار بورد الريليهات" in docs/دليل_تشغيل_الراسبيري.md.
        self.all_off()
        for dev in (self._flow, self._sonar):
            dev.close()
