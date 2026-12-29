"""Is tonight's look still to be done? GitHub's free timer is often late and sometimes skips a turn, so the robot gets
several tries a night (.github/workflows/site.yml). The first one that comes does the work; to the others this says no."""
import datetime as dt
import json
import pathlib

BEGINS = dt.timedelta(hours=15, minutes=30)    # 9 pm in Chennai: by then the day's photos have arrived


def night(moment):
    return (moment - BEGINS).date()


def due(checked, now):
    return night(checked) < night(now)


if __name__ == '__main__':
    status = pathlib.Path(__file__).parents[1] / 'web' / 'data' / 'status.json'
    print('yes' if due(dt.datetime.fromisoformat(json.loads(status.read_text())['checked']), dt.datetime.now(dt.timezone.utc)) else 'no')
