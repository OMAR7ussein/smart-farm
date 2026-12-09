from datetime import datetime
from zoneinfo import ZoneInfo

from smartfarm import scheduler

TZ = ZoneInfo("Africa/Cairo")
never = lambda k: False  # noqa: E731


def at(s):
    return datetime.fromisoformat(s).replace(tzinfo=TZ)


def test_once_due_and_grace():
    s = [{"id": "a", "plot": 1, "time": "06:30", "liters": 1, "repeat": "once", "date": "2026-12-20"}]
    assert scheduler.due(s, at("2026-12-20T06:29"), 10, never) == []
    assert len(scheduler.due(s, at("2026-12-20T06:30"), 10, never)) == 1
    assert len(scheduler.due(s, at("2026-12-20T06:39"), 10, never)) == 1
    assert scheduler.due(s, at("2026-12-20T06:41"), 10, never) == []
    assert scheduler.due(s, at("2026-12-21T06:30"), 10, never) == []


def test_weekly_js_weekdays():
    # 2026-12-20 is a Sunday -> JS weekday 0
    s = [{"id": "w", "plot": 2, "time": "07:00", "liters": 1, "repeat": "weekly", "weekdays": [0, 3]}]
    assert len(scheduler.due(s, at("2026-12-20T07:01"), 10, never)) == 1   # Sun
    assert scheduler.due(s, at("2026-12-21T07:01"), 10, never) == []       # Mon
    assert len(scheduler.due(s, at("2026-12-23T07:01"), 10, never)) == 1   # Wed


def test_daily_range_paused_and_fired():
    s = [{"id": "d", "plot": 3, "time": "05:00", "liters": 1, "repeat": "daily",
          "start_date": "2026-12-10", "end_date": "2026-12-12"}]
    assert scheduler.due(s, at("2026-12-09T05:00"), 10, never) == []
    assert len(scheduler.due(s, at("2026-12-11T05:00"), 10, never)) == 1
    assert scheduler.due(s, at("2026-12-13T05:00"), 10, never) == []
    assert scheduler.due(s, at("2026-12-11T05:00"), 10, lambda k: True) == []
    s[0]["paused"] = True
    assert scheduler.due(s, at("2026-12-11T05:00"), 10, never) == []


def test_after_midnight_grace():
    s = [{"id": "n", "plot": 1, "time": "23:55", "liters": 1, "repeat": "daily"}]
    assert len(scheduler.due(s, at("2026-12-12T00:02"), 10, never)) == 1


def test_missed():
    s = [{"id": "m", "plot": 1, "time": "06:00", "liters": 1, "repeat": "daily"}]
    out = scheduler.missed(s, at("2026-12-10T12:00"), at("2026-12-12T12:00"), 10, never)
    assert [k for _, k, _ in out] == ["m@2026-12-11T06:00", "m@2026-12-12T06:00"]
