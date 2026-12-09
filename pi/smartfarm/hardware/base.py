"""Hardware interface. The real Pi and the simulator both implement this — nothing else differs."""
from __future__ import annotations

from abc import ABC, abstractmethod


class Hardware(ABC):
    """Plots are numbered 1..N everywhere."""

    # ---- outputs
    @abstractmethod
    def set_valve(self, plot: int, on: bool) -> None: ...

    @abstractmethod
    def set_pump(self, on: bool) -> None: ...

    # ---- inputs
    @abstractmethod
    def moisture_voltage(self, plot: int) -> float | None:
        """Raw sensor voltage, or None if the read failed."""

    @abstractmethod
    def tank_distance_cm(self) -> float | None:
        """Distance from the ultrasonic sensor to the water surface, or None if the read failed."""

    @abstractmethod
    def flow_pulses(self) -> int:
        """Total pulses counted since start (monotonic counter)."""

    def all_off(self) -> None:
        self.set_pump(False)
        for p in range(1, self.plots + 1):
            self.set_valve(p, False)

    def close(self) -> None:
        self.all_off()

    plots: int = 6
