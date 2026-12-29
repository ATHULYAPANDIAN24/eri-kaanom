"""The robot's timer: many tries a night, one look."""
import datetime as dt
import re

from engine import night, state

HOUR = dt.timedelta(hours=1)


def tries():
    """The times in the workflow, from one evening to the next morning."""
    minute, hours = re.search(r"cron: '(\d+) ([\d,]+) \* \* \*'", (state.ROOT / '.github/workflows/site.yml').read_text()).groups()
    return [dt.datetime(2026, 12, 30 if int(h) < 15 else 29, int(h), int(minute), tzinfo=dt.timezone.utc) for h in hours.split(',')]


def test_whichever_try_comes_first_does_the_work():
    times = tries()
    assert len(times) >= 4 and times == sorted(times)
    for i, first in enumerate(times):
        assert night.due(times[0] - 24 * HOUR, first)
        assert not any(night.due(first, later) for later in times[i + 1:])


def test_a_late_try_and_a_look_by_day():
    evening = tries()[0]
    assert not night.due(evening, evening + 14 * HOUR)               # it comes 14 hours late: the night's look is long done
    assert night.due(evening + 14 * HOUR, evening + 24 * HOUR)       # it was the only one that came: the next evening looks again
    assert night.due(evening - 3 * HOUR, evening)                    # somebody looked in the afternoon, before the photos arrived
