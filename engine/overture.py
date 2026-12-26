"""Names and shapes from Overture Maps (free, open data on AWS): lakes, marshes, areas, streets, places."""
import os
import re

import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs
import requests

from . import area

BUCKET = 'overturemaps-us-west-2'


def latest_release():
    page = requests.get(f'https://{BUCKET}.s3.us-west-2.amazonaws.com/',
                        params={'list-type': 2, 'delimiter': '/', 'prefix': 'release/'}, timeout=40)
    page.raise_for_status()
    return max(re.findall(r'<Prefix>release/([^/<]+)/</Prefix>', page.text))


def _s3():
    extra = {}
    if os.environ.get('HTTPS_PROXY'):
        extra['proxy_options'] = os.environ['HTTPS_PROXY']
    if os.environ.get('SSL_CERT_FILE'):
        extra['tls_ca_file_path'] = os.environ['SSL_CERT_FILE']
    return fs.S3FileSystem(anonymous=True, region='us-west-2', **extra)


def rows(theme, kind, columns, extra=None, release=None):
    """Every feature of one kind that touches the map area, as a list of dicts."""
    west, south, east, north = area.degrees_box()
    box = lambda c: pc.field('bbox', c)
    where = (box('xmin') < east) & (box('xmax') > west) & (box('ymin') < north) & (box('ymax') > south)
    if extra is not None:
        where &= extra
    folder = f'{BUCKET}/release/{release or latest_release()}/theme={theme}/type={kind}/'
    return ds.dataset(folder, filesystem=_s3(), format='parquet').to_table(columns=columns, filter=where).to_pylist()
