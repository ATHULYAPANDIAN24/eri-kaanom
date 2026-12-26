"""Web API on AWS Lambda, behind API Gateway.

    GET  /check?lat=12.86&lon=80.21    was there a lake at this spot?
    GET  /lakes/12                     one lake
    POST /follow {"email", "lake"}     e-mail me when this lake changes (SNS asks the person to confirm first)
"""
import datetime as dt
import hashlib
import json
import logging
import os
import re

import boto3

log = logging.getLogger()
log.setLevel(logging.INFO)
EMAIL = re.compile(r'[^@\s<>"]{1,64}@[^@\s<>"]{1,190}\.[A-Za-z]{2,24}')
MOST_PER_DAY = 5                                               # confirmation mails one address can be sent in a day


class Refused(Exception):
    def __init__(self, status, say):
        super().__init__(say)
        self.status = status


def number(value, name):
    try:
        value = float(value)
    except (TypeError, ValueError):
        raise Refused(400, f'Send {name} as a number.') from None
    if value != value or abs(value) > 1e6:
        raise Refused(400, f'Send {name} as a number.')
    return value


def check(event, aws):
    from engine import ask
    q = event.get('queryStringParameters') or {}
    lat, lon = number(q.get('lat'), 'lat'), number(q.get('lon'), 'lon')
    if not (-90 <= lat <= 90 and -180 <= lon <= 180 and ask.covers(lat, lon)):
        raise Refused(404, 'That place is outside our map.')
    return ask.spot(lat, lon)


def one_lake(value):
    from engine import ask
    found = next((f for f in ask.book()[0] if str(f['id']) == str(value)), None)
    if not found:
        raise Refused(404, 'No lake has that number.')
    return found


def lake(event, aws):
    return one_lake((event.get('pathParameters') or {}).get('id'))


def follow(event, aws):
    try:
        body = json.loads(event.get('body') or '')
        email, wanted = body['email'].strip().lower(), body['lake']
    except (ValueError, KeyError, TypeError, AttributeError):
        raise Refused(400, 'Send an email and a lake number.') from None
    if not EMAIL.fullmatch(email):
        raise Refused(400, 'That does not look like an email address.')
    found = one_lake(wanted)
    today = dt.datetime.now(dt.timezone.utc)
    who = hashlib.sha256(f'{os.environ["TOPIC_PREFIX"]}{email}'.encode()).hexdigest()[:32]          # we never store the address itself
    hits = aws['table'].update_item(
        Key={'id': f'limit#{today:%Y-%m-%d}#{who}'}, UpdateExpression='ADD hits :one SET expires = if_not_exists(expires, :end)',
        ExpressionAttributeValues={':one': 1, ':end': int(today.timestamp()) + 2 * 86400}, ReturnValues='UPDATED_NEW')['Attributes']['hits']
    if hits > MOST_PER_DAY:
        raise Refused(429, 'That is enough for today. Please try again tomorrow.')
    topic = aws['sns'].create_topic(Name=f'{os.environ["TOPIC_PREFIX"].rsplit(":", 1)[1]}{found["id"]}')['TopicArn']     # returns the old one if it exists
    aws['sns'].subscribe(TopicArn=topic, Protocol='email', Endpoint=email)
    return {'say': 'Check your inbox and press confirm.'}


ROUTES = {'GET /check': check, 'GET /lakes/{id}': lake, 'POST /follow': follow}
_aws = {}


def handler(event, context, aws=None):
    if aws is None and not _aws:
        bring_data()
        _aws.update(sns=boto3.client('sns'), table=boto3.resource('dynamodb').Table(os.environ['TABLE']))
    status, body = 200, None
    try:
        route = ROUTES.get(event.get('routeKey'))
        if not route:
            raise Refused(404, 'There is nothing at this address.')
        body = route(event, aws or _aws)
    except Refused as no:
        status, body = no.status, {'say': str(no)}
    except Exception:                                          # the visitor gets a plain sentence, the log gets the details
        log.exception('failed %s', event.get('routeKey'))
        status, body = 500, {'say': 'Something broke on our side. Please try again.'}
    log.info(json.dumps({'route': event.get('routeKey'), 'status': status}))
    return {'statusCode': status, 'headers': {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'},
            'body': json.dumps(body, ensure_ascii=False)}


def bring_data():
    """Cold start: fetch the four data files the answers need."""
    from engine import state
    s3 = boto3.client('s3')
    state.WEB.mkdir(parents=True, exist_ok=True)
    for name in ('lakes.json', 'outlines.json', 'ground.png', 'ground.json'):
        s3.download_file(os.environ['BUCKET'], f'site/data/{name}', str(state.WEB / name))
