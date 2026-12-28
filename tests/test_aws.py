"""The AWS handlers with stand-ins for S3, SNS and DynamoDB: no account, no internet."""
import json
import re

import pytest
from botocore.exceptions import ClientError

from aws import api, daily
from engine import ask  # noqa: F401  loaded now, so that it reads the real data and not the empty folder a test gives the daily job

PREFIX = 'arn:aws:sns:ap-south-1:1:eri-lake-'


class Table:
    def __init__(self):
        self.rows = {}

    def put_item(self, Item, ConditionExpression):
        if Item['id'] in self.rows:
            raise ClientError({'Error': {'Code': 'ConditionalCheckFailedException'}}, 'PutItem')
        self.rows[Item['id']] = Item

    def update_item(self, Key, ExpressionAttributeValues, **_):
        row = self.rows.setdefault(Key['id'], {'hits': 0, 'expires': ExpressionAttributeValues[':end']})
        row['hits'] += 1
        return {'Attributes': {'hits': row['hits']}}


class Sns:
    def __init__(self, topics=()):
        self.topics, self.sent, self.people = set(topics), [], []

    def create_topic(self, Name):
        self.topics.add(PREFIX.rsplit(':', 1)[0] + ':' + Name)
        return {'TopicArn': PREFIX.rsplit(':', 1)[0] + ':' + Name}

    def subscribe(self, TopicArn, Protocol, Endpoint):
        self.people.append((TopicArn, Endpoint))

    def publish(self, TopicArn, Subject, Message):
        if TopicArn not in self.topics:
            raise ClientError({'Error': {'Code': 'NotFound'}}, 'Publish')
        self.sent.append((TopicArn, Subject, Message))


class S3:
    """A bucket in memory that remembers the order of uploads."""

    def __init__(self, files):
        self.files, self.order, self.extra = dict(files), [], {}

    def get_paginator(self, _):
        import hashlib
        return type('P', (), {'paginate': lambda _, Bucket: [{'Contents': [{'Key': k, 'ETag': f'"{hashlib.md5(v).hexdigest()}"'} for k, v in self.files.items()]}]})()

    def download_file(self, bucket, key, path):
        with open(path, 'wb') as f:
            f.write(self.files[key])

    def upload_file(self, path, bucket, key, ExtraArgs):
        with open(path, 'rb') as f:
            self.files[key] = f.read()
        self.order.append(key)
        self.extra[key] = ExtraArgs

    def delete_objects(self, Bucket, Delete):
        for o in Delete['Objects']:
            del self.files[o['Key']]


@pytest.fixture(autouse=True)
def env(monkeypatch, tmp_path):
    for k, v in {'TOPIC_PREFIX': PREFIX, 'BUCKET': 'b', 'TABLE': 't', 'SITE': 'https://s.example/', 'ERI_HOME': str(tmp_path)}.items():
        monkeypatch.setenv(k, v)


def ask(route, aws=None, **event):
    out = api.handler({'routeKey': route, **event}, None, aws or {'sns': Sns(), 'table': Table()})
    return out['statusCode'], json.loads(out['body'])


def test_check_answers_like_the_page():
    status, body = ask('GET /check', queryStringParameters={'lat': '13.165', 'lon': '80.18'})
    assert status == 200 and body['answer'] == 'inside' and body['lake']['en'] == 'Puzhal Lake'


@pytest.mark.parametrize('q, status', [(None, 400), ({'lat': 'x', 'lon': '80'}, 400), ({'lat': 'nan', 'lon': '80'}, 400), ({'lat': '28.6', 'lon': '77.2'}, 404), ({'lat': '900', 'lon': '80'}, 404)])
def test_check_refuses_nonsense_politely(q, status):
    got, body = ask('GET /check', queryStringParameters=q)
    assert got == status and body['say'].endswith('.')


def test_lake_and_unknown_addresses():
    assert ask('GET /lakes/{id}', pathParameters={'id': '2'})[1]['en'] == 'Puzhal Lake'
    assert ask('GET /lakes/{id}', pathParameters={'id': '99999'})[0] == 404
    assert ask('GET /nothing')[0] == 404


def test_follow_subscribes_and_never_stores_the_address():
    aws = {'sns': Sns(), 'table': Table()}
    status, body = ask('POST /follow', aws, body=json.dumps({'email': ' Someone@Example.com ', 'lake': 2}))
    assert status == 200 and aws['sns'].people == [(PREFIX + '2', 'someone@example.com')]
    assert 'someone' not in json.dumps(aws['table'].rows) and 'confirm' in body['say']


def test_nobody_can_flood_an_inbox():
    aws = {'sns': Sns(), 'table': Table()}
    answers = [ask('POST /follow', aws, body=json.dumps({'email': 'a@b.co', 'lake': n}))[0] for n in range(1, 8)]
    assert answers == [200] * 5 + [429] * 2 and len(aws['sns'].people) == 5


@pytest.mark.parametrize('body', [None, '', '[]', '{"email": 5, "lake": 1}', '{"email": "no", "lake": 1}', '{"email": "a@b.co\\nBcc: x@y.z", "lake": 1}'])
def test_follow_refuses_bad_input(body):
    assert ask('POST /follow', body=body)[0] == 400


def test_a_broken_part_gives_a_plain_sentence():
    class Down(Table):
        def update_item(self, **_):
            raise ClientError({'Error': {'Code': 'InternalServerError'}}, 'UpdateItem')
    status, body = ask('POST /follow', {'sns': Sns(), 'table': Down()}, body=json.dumps({'email': 'a@b.co', 'lake': 1}))
    assert status == 500 and 'InternalServerError' not in body['say']


def site():
    lakes = [{'id': 1, 'en': 'Test Lake', 'kind': 'lake', 'near': 'Here'}, {'id': 2, 'en': '', 'kind': 'marsh', 'near': 'There'}]
    spots = {'features': [{'properties': {'kind': k, 'no': n, 'lake': lake, 'ha': 1.2, 'since': '2026-12-27'}} for k, n, lake in (('new', 7, 1), ('new', 8, 2), ('lost', 10001, 1))]}
    return {'site/index.html': b'<p>', 'site/data/lakes.json': json.dumps(lakes).encode(), 'site/data/spots.json': json.dumps(spots).encode(),
            'site/data/status.json': b'{}', 'site/photos/2026-11-20/12/1/1.webp': b'old', 'state/log.json': b'[]',
            'site/data/city/11842-7596.bin': b'houses', 'site/data/streets/11842-7596.pbf': b'streets'}


def test_daily_uploads_only_changes_in_a_safe_order(tmp_path):
    s3, sns, table = S3(site()), Sns([PREFIX + '1']), Table()

    def run(now):
        assert not (tmp_path / 'web/data/city').exists() and not (tmp_path / 'web/data/streets').exists()      # not needed, so not fetched
        (tmp_path / 'web/data/status.json').write_text('{"new": 1}')
        (tmp_path / 'web/data/water.json').write_text('{}')
        (tmp_path / 'web/photos/2026-11-20/12/1/1.webp').unlink()
        new = tmp_path / 'web/photos/2026-12-27/12/1/1.webp'
        new.parent.mkdir(parents=True)
        new.write_bytes(b'new')
        return {'new': ['2026-12-27']}
    result = daily.handler({}, None, s3, sns, table, run)
    assert s3.order == ['site/photos/2026-12-27/12/1/1.webp', 'site/data/water.json', 'site/data/status.json']
    assert s3.files['site/data/city/11842-7596.bin'] == b'houses' and s3.files['site/data/streets/11842-7596.pbf'] == b'streets'
    assert 'site/photos/2026-11-20/12/1/1.webp' not in s3.files and s3.extra[s3.order[0]]['ContentType'] == 'image/webp'
    assert result == {'new_passes': 1, 'files_changed': 3, 'followers_told': 1}
    assert sns.sent[0][1] == 'Test Lake: something changed' and '#spot-7' in sns.sent[0][2]
    # the next day the same alarm is still on the map, but nobody is told twice
    assert daily.handler({}, None, s3, sns, table, lambda now: {'new': []})['followers_told'] == 0 and len(sns.sent) == 1


def test_a_failed_run_uploads_nothing():
    s3 = S3(site())
    before = dict(s3.files)
    with pytest.raises(RuntimeError):
        daily.handler({}, None, s3, Sns(), Table(), lambda now: (_ for _ in ()).throw(RuntimeError('satellite server down')))
    assert s3.files == before


def test_no_names_or_blame_in_the_mail():
    source = open(daily.__file__).read()
    assert not re.search(r'illegal|encroach|owner', source, re.I)
