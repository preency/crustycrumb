"""Safaricom Daraja (M-Pesa) client: OAuth token, STK push, status query.

Credentials come from environment variables (see .env.example):
  MPESA_ENV=sandbox|production, MPESA_CONSUMER_KEY, MPESA_CONSUMER_SECRET,
  MPESA_SHORTCODE, MPESA_PASSKEY, MPESA_CALLBACK_BASE_URL
"""
import base64
import datetime
import os
import secrets

import requests

_BASE = {
    'sandbox': 'https://sandbox.safaricom.co.ke',
    'production': 'https://api.safaricom.co.ke',
}


def _settings():
    env = os.environ.get('MPESA_ENV', 'sandbox')
    return {
        'base': _BASE.get(env, _BASE['sandbox']),
        'key': os.environ.get('MPESA_CONSUMER_KEY', ''),
        'secret': os.environ.get('MPESA_CONSUMER_SECRET', ''),
        'shortcode': os.environ.get('MPESA_SHORTCODE', ''),
        'passkey': os.environ.get('MPESA_PASSKEY', ''),
        'callback_base': os.environ.get('MPESA_CALLBACK_BASE_URL', ''),
    }


def configured():
    s = _settings()
    return all([s['key'], s['secret'], s['shortcode'], s['passkey'], s['callback_base']])


def mode():
    """'simulate' runs the full STK flow locally (no Daraja account needed);
    'live' talks to the real Daraja API with your credentials."""
    return 'simulate' if os.environ.get('MPESA_SIMULATE', '1') == '1' else 'live'


def simulate_push(phone, amount, ref):
    return {
        'MerchantRequestID': 'SIM-MERCH-' + secrets.token_hex(3).upper(),
        'CheckoutRequestID': 'SIM-CHECKOUT-' + secrets.token_hex(3).upper(),
        'ResponseCode': '0',
        'ResponseDescription': 'Simulator: request accepted for processing',
        'CustomerMessage': 'Simulator: request accepted for processing',
    }


def simulate_receipt():
    return 'SIM' + secrets.token_hex(4).upper()


def access_token():
    s = _settings()
    auth = base64.b64encode(f"{s['key']}:{s['secret']}".encode()).decode()
    r = requests.get(
        s['base'] + '/oauth/v1/generate?grant_type=client_credentials',
        headers={'Authorization': 'Basic ' + auth},
        timeout=30,
    )
    r.raise_for_status()
    return r.json()['access_token']


def timestamp():
    return datetime.datetime.now().strftime('%Y%m%d%H%M%S')


def password(ts):
    s = _settings()
    raw = f"{s['shortcode']}{s['passkey']}{ts}".encode()
    return base64.b64encode(raw).decode()


def normalize_phone(phone):
    digits = ''.join(c for c in str(phone or '') if c.isdigit())
    if digits.startswith('254'):
        return digits
    if digits.startswith('0'):
        return '254' + digits[1:]
    return '254' + digits


def stk_push(phone, amount, ref):
    """Send an STK push. Returns the Daraja response dict."""
    s = _settings()
    ts = timestamp()
    payload = {
        'BusinessShortCode': s['shortcode'],
        'Password': password(ts),
        'Timestamp': ts,
        'TransactionType': 'CustomerPayBillOnline',
        'Amount': int(amount),
        'PartyA': phone,
        'PartyB': s['shortcode'],
        'PhoneNumber': phone,
        'CallBackURL': s['callback_base'].rstrip('/') + '/api/mpesa/callback',
        'AccountReference': ref[:12],
        'TransactionDesc': 'CrustyCrumb order ' + ref,
    }
    r = requests.post(
        s['base'] + '/mpesa/stkpush/v1/processrequest',
        json=payload,
        headers={'Authorization': 'Bearer ' + access_token()},
        timeout=30,
    )
    r.raise_for_status()
    return r.json()


def stk_query(checkout_request_id):
    """Poll Daraja for the result of an STK push."""
    s = _settings()
    ts = timestamp()
    payload = {
        'BusinessShortCode': s['shortcode'],
        'Password': password(ts),
        'Timestamp': ts,
        'CheckoutRequestID': checkout_request_id,
    }
    r = requests.post(
        s['base'] + '/mpesa/stkpushquery/v1/query',
        json=payload,
        headers={'Authorization': 'Bearer ' + access_token()},
        timeout=30,
    )
    r.raise_for_status()
    return r.json()


def parse_callback(body):
    """Extract {checkout_request_id, result_code, result_desc, receipt}."""
    cb = (body or {}).get('Body', {}).get('stkCallback', {})
    metadata = cb.get('CallbackMetadata') or {}
    receipt = None
    for item in metadata.get('Item', []) or []:
        if item.get('Name') == 'MpesaReceiptNumber':
            receipt = item.get('Value')
    return {
        'checkout_request_id': cb.get('CheckoutRequestID'),
        'result_code': cb.get('ResultCode'),
        'result_desc': cb.get('ResultDesc'),
        'receipt': receipt,
    }