"""The daily job on AWS Lambda: bring the site from S3, run the engine, send back what changed, tell the followers.

If anything raises, nothing has been uploaded yet, Lambda tries twice more, and then the event lands in the
dead-letter queue, which rings the team's alarm. Visitors keep seeing the last good map.
"""
import concurrent.futures as cf
import datetime as dt
import hashlib
import json
import logging
import mimetypes
import os
from pathlib import Path

import boto3
from botocore.exceptions import ClientError

log = logging.getLogger()
log.setLevel(logging.INFO)
FOLDERS = {'site/': 'web/', 'state/': 'state/'}               # in the bucket -> on disk
NEVER_CHANGE = ('site/data/city/', 'site/data/streets/')      # 675 map squares the daily job neither reads nor writes
FOREVER, SHORT = 'public,max-age=31536000,immutable', 'public,max-age=300'
mimetypes.add_type('image/webp', '.webp')
mimetypes.add_type('application/manifest+json', '.webmanifest')


def local_name(key):
    """Where a file of the bucket goes on disk, or None if the daily job has no use for it."""
    if key.startswith(NEVER_CHANGE):
        return None
    return next((disk + key[len(cloud):] for cloud, disk in FOLDERS.items() if key.startswith(cloud)), None)


def cloud_name(path):
    return next(cloud + path[len(disk):] for cloud, disk in FOLDERS.items() if path.startswith(disk))


def pull(s3, bucket, home):
    """Copy the bucket to `home`. Returns {key: md5} as it was before the run."""
    pages = s3.get_paginator('list_objects_v2').paginate(Bucket=bucket)
    keys = {o['Key']: o['ETag'].strip('"') for page in pages for o in page.get('Contents', []) if local_name(o['Key'])}

    def one(key):
        path = home / local_name(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        s3.download_file(bucket, key, str(path))
    with cf.ThreadPoolExecutor(24) as pool:
        list(pool.map(one, keys))
    return keys


def push(s3, bucket, home, before):
    """Upload only what changed. Photos go first and status.json last, so the page never points at a missing file."""
    files = {cloud_name(p.relative_to(home).as_posix()): p for folder in FOLDERS.values() for p in (home / folder).rglob('*') if p.is_file()}
    changed = [k for k, p in files.items() if before.get(k) != hashlib.md5(p.read_bytes(), usedforsecurity=False).hexdigest()]
    order = lambda k: (0 if '/photos/' in k else 2 if k.endswith('status.json') else 1, k)

    def one(key):
        s3.upload_file(str(files[key]), bucket, key, ExtraArgs={
            'ContentType': mimetypes.guess_type(key)[0] or 'application/octet-stream', 'CacheControl': FOREVER if '/photos/' in key else SHORT})
    for step in (0, 1, 2):
        with cf.ThreadPoolExecutor(16) as pool:
            list(pool.map(one, [k for k in sorted(changed, key=order) if order(k)[0] == step]))
    gone = [k for k in before if k not in files and k.startswith('site/photos/')]
    for a in range(0, len(gone), 1000):
        s3.delete_objects(Bucket=bucket, Delete={'Objects': [{'Key': k} for k in gone[a:a + 1000]]})
    return changed


def name_of(lake):
    return lake['en'] or f'{lake["kind"]} near {lake["near"]}'


def tell(table, sns, topic_prefix, site, home):
    """One message per new alarm to the people who follow that lake. The table makes sure each alarm is sent once."""
    lakes = {f['id']: f for f in json.loads((home / 'web/data/lakes.json').read_text())}
    told = 0
    for f in json.loads((home / 'web/data/spots.json').read_text())['features']:
        p = f['properties']
        if p['kind'] != 'new':
            continue
        try:
            table.put_item(Item={'id': f'alarm#{p["no"]}', 'lake': p['lake'], 'since': p['since']}, ConditionExpression='attribute_not_exists(id)')
        except ClientError as e:
            if e.response['Error']['Code'] == 'ConditionalCheckFailedException':
                continue                                       # already told
            raise
        try:
            sns.publish(TopicArn=f'{topic_prefix}{p["lake"]}', Subject=f'{name_of(lakes[p["lake"]])}: something changed'[:99],
                        Message=(f'{p["ha"]} hectares of {name_of(lakes[p["lake"]])} now look like buildings or filled ground.\n'
                                 f'Before and after: {site}#spot-{p["no"]}\n\nIt can also be official work. Please look at the photos before you act.'))
            told += 1
        except ClientError as e:
            if e.response['Error']['Code'] not in ('NotFound', 'NotFoundException'):
                raise                                          # NotFound: nobody follows this lake yet
    return told


def handler(event, context, s3=None, sns=None, table=None, run=None):
    home, bucket = Path(os.environ['ERI_HOME']), os.environ['BUCKET']
    s3, sns = s3 or boto3.client('s3'), sns or boto3.client('sns')
    table = table or boto3.resource('dynamodb').Table(os.environ['TABLE'])
    before = pull(s3, bucket, home)
    if run is None:
        from engine.update import run                          # after pull: the engine reads its state from ERI_HOME
    entry = run(dt.datetime.now(dt.timezone.utc))
    changed = push(s3, bucket, home, before)
    told = tell(table, sns, os.environ['TOPIC_PREFIX'], os.environ['SITE'], home)
    result = {'new_passes': len(entry['new']), 'files_changed': len(changed), 'followers_told': told}
    log.info(json.dumps(result))
    return result
