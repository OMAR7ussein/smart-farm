"""Scheduled irrigation: decide which schedule occurrences are due now.

Schedule format (sent by the server, see docs/MQTT.md):
  {"id": "s1", "plot": 3, "time": "06:30", "liters": 1.5,
   "repeat": "once" | "daily" | "weekly",
   "date": "2026-12-20",          # once only
   "weekdays": [0, 2, 4],         # weekly only, 0 = Sunday ... 6 = Saturday (same as JavaScript getDay())
   "start_date": null, "end_date": null,   # optional, inclusive, for daily / weekly
   "paused": false}
"""
from __future__ import annotations

from datetime import date, datetime, timedelta


def js_weekday(d: date) -> int:
    return (d.weekday() + 1) % 7  # Python Mon=0 -> JS Sun=0


def occurrence_on(s: dict, day: date) -> bool:
    """Does schedule s have an occurrence on this calendar day?"""
    rep = s.get("repeat", "once")
    if rep == "once":
        return s.get("date") == day.isoformat()
    if s.get("start_date") and day.isoformat() < s["start_date"]:
        return False
    if s.get("end_date") and day.isoformat() > s["end_date"]:
        return False
    if rep == "daily":
        return True
    if rep == "weekly":
        return js_weekday(day) in (s.get("weekdays") or [])
    return False


def due(schedules: list[dict], now: datetime, grace_min: float, was_fired) -> list[tuple[dict, str, datetime]]:
    """Occurrences whose time has come (up to grace_min late) and that haven't run yet.
    Returns (schedule, occurrence_key, scheduled_datetime). Checks today and yesterday (for runs just after midnight)."""
    out = []
    for s in schedules:
        if s.get("paused"):
            continue
        try:
            hh, mm = (int(x) for x in s["time"].split(":"))
        except (KeyError, ValueError):
            continue
        for day in (now.date(), now.date() - timedelta(days=1)):
            if not occurrence_on(s, day):
                continue
            at = datetime(day.year, day.month, day.day, hh, mm, tzinfo=now.tzinfo)
            if at <= now < at + timedelta(minutes=grace_min):
                key = f"{s['id']}@{day.isoformat()}T{s['time']}"
                if not was_fired(key):
                    out.append((s, key, at))
    out.sort(key=lambda x: x[2])
    return out


def missed(schedules: list[dict], since: datetime, now: datetime, grace_min: float, was_fired) -> list[tuple[dict, str, datetime]]:
    """Occurrences between `since` and now that are already past their grace window and never ran
    (e.g. the Pi was off). Reported to the server as 'skipped / missed'."""
    out = []
    day = since.date()
    while day <= now.date():
        for s in schedules:
            if s.get("paused") or not occurrence_on(s, day):
                continue
            try:
                hh, mm = (int(x) for x in s["time"].split(":"))
            except (KeyError, ValueError):
                continue
            at = datetime(day.year, day.month, day.day, hh, mm, tzinfo=now.tzinfo)
            key = f"{s['id']}@{day.isoformat()}T{s['time']}"
            if since <= at and at + timedelta(minutes=grace_min) <= now and not was_fired(key):
                out.append((s, key, at))
        day += timedelta(days=1)
    return out
