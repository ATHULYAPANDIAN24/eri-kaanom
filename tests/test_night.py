"""The robot's timer: a try every hour, one look a night."""
import datetime as dt
import re

from engine import night, state

HOUR = dt.timedelta(hours=1)


def tries():
    """The times in the workflow, from 9 pm in Chennai to the next evening."""
    minute = int(re.search(r"cron: '(\d+) \* \* \* \*'", (state.ROOT / '.github/workflows/site.yml').read_text())[1])
    return [dt.datetime(2026, 12, 29, 15, minute, tzinfo=dt.timezone.utc) + h * HOUR for h in range(24)]


def test_whichever_try_comes_first_does_the_work():
    times = tries()
    for i, first in enumerate(times):
        assert night.due(times[0] - 24 * HOUR, first)
        assert not any(night.due(first, later) for later in times[i + 1:])


def test_a_late_try_and_a_look_by_day():
    evening = tries()[0]
    assert not night.due(evening, evening + 14 * HOUR)               # it comes 14 hours late: the night's look is long done
    assert night.due(evening + 14 * HOUR, evening + 24 * HOUR)       # it was the only one that came: the next evening looks again
    assert night.due(evening - 3 * HOUR, evening)                    # somebody looked in the afternoon, before the photos arrived
