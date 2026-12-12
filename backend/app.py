"""CrustyCrumb Bakery backend (Flask + MySQL + M-Pesa).

Serves the static site, the JSON API the frontend already calls
(/api/products, /api/orders, /api/order, /api/inquiries, /api/newsletter),
the M-Pesa STK push flow, and the admin dashboard.

Run:  python backend/app.py    (then open http://127.0.0.1:5000)
"""
import json
import os
import re
import secrets as pysecrets
from datetime import datetime
from pathlib import Path

import pymysql

import db
import mpesa
from flask import (Flask, jsonify, redirect, render_template, request,
                   send_from_directory, session)
from werkzeug.exceptions import HTTPException
from werkzeug.security import check_password_hash, generate_password_hash

ROOT = Path(__file__).resolve().parent.parent  # project root (static files)
BIND_HOST = os.environ.get('BIND_HOST', '127.0.0.1')
BIND_PORT = int(os.environ.get('BIND_PORT', '5000'))
# Flat fee for deliveries outside Nairobi (KES); Nairobi delivery stays free
DELIVERY_FEE_OUTSIDE = max(0, int(os.environ.get('DELIVERY_FEE_OUTSIDE', '300')))

try:
    from dotenv import load_dotenv
    load_dotenv(ROOT / '.env')
    load_dotenv(Path(__file__).resolve().parent / '.env')
except ImportError:
    pass

app = Flask(__name__, static_folder=None)
app.secret_key = os.environ.get('SECRET_KEY') or pysecrets.token_hex(32)
ADMIN_PASSWORD_HASH = generate_password_hash(os.environ.get('ADMIN_PASSWORD', 'crustycrumb'))

ORDER_STATUSES = ['pending', 'confirmed', 'completed', 'cancelled']
INQUIRY_STATUSES = ['new', 'quoted', 'contacted', 'closed']


# ---------- helpers ----------
def ok(data=None, code=200):
    return jsonify({'ok': True, 'data': data}), code


def err(message, code=400):
    return jsonify({'ok': False, 'error': message}), code


def request_data():
    if request.is_json:
        data = request.get_json(silent=True)
        return data if isinstance(data, dict) else {}
    return request.form.to_dict() if request.form else {}


def digits_phone(value):
    digits = ''.join(c for c in str(value or '') if c.isdigit())
    return len(digits) >= 9


def clean(value, max_len=255):
    return str(value or '').strip()[:max_len]


def preg_digits(value):
    return re.sub(r'\D', '', str(value))


# Only truly public files are servable (keeps backend/, .env, .py, .sql secret)
SERVE_EXT = ('.html', '.css', '.js', '.svg', '.webmanifest', '.txt', '.xml',
             '.ico', '.png')


# ---------- static site ----------
@app.route('/')
def index():
    return send_from_directory(ROOT, 'index.html')


@app.route('/<path:filename>')
def static_files(filename):
    if filename.startswith('api/'):
        return err('Not found', 404)
    target = ROOT / filename
    if (target.suffix.lower() in SERVE_EXT and '..' not in filename and
            not any(part.startswith('.') for part in target.parts)):
        if target.is_file():
            return send_from_directory(ROOT, filename)
    return send_from_directory(ROOT, '404.html'), 404


# ---------- error handling + headers ----------
@app.after_request
def security_headers(resp):
    resp.headers['X-Content-Type-Options'] = 'nosniff'
    resp.headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'
    resp.headers['X-Frame-Options'] = 'SAMEORIGIN'
    return resp


@app.errorhandler(HTTPException)
def http_error(e):
    if request.path.startswith('/api/'):
        return err(e.name, e.code)
    if e.code == 404:
        return send_from_directory(ROOT, '404.html'), 404
    return e


@app.errorhandler(Exception)
def unhandled_error(e):
    # Never leak tracebacks or raw DB errors to the client
    if isinstance(e, pymysql.err.Error):
        return err('Database unavailable. Start MySQL in the XAMPP Control Panel, then reload.', 503)
    return err('Server error', 500)


# ---------- products ----------
@app.route('/api/products', methods=['GET'])
def products():
    category = clean(request.args.get('category', ''), 20)
    if category and category != 'all':
        rows = db.query_all(
            'SELECT sku, name, category, description, price, image, badge '
            'FROM products WHERE active = 1 AND category = %s ORDER BY id ASC',
            (category,))
    else:
        rows = db.query_all(
            'SELECT sku, name, category, description, price, image, badge '
            'FROM products WHERE active = 1 ORDER BY id ASC')
    return ok(rows)


# ---------- orders ----------
@app.route('/api/orders', methods=['GET', 'POST'])
def orders():

    if request.method == 'GET':
        status = clean(request.args.get('status', ''), 20)
        if status:
            rows = db.query_all(
                'SELECT ref, name, phone, type, address, preferred_time AS time, note, '
                'items, total, delivery_zone, delivery_fee, status, payment_status, createdAt '
                'FROM orders WHERE status = %s ORDER BY id DESC LIMIT 200', (status,))
        else:
            rows = db.query_all(
                'SELECT ref, name, phone, type, address, preferred_time AS time, note, '
                'items, total, delivery_zone, delivery_fee, status, payment_status, createdAt '
                'FROM orders ORDER BY id DESC LIMIT 200')
        for row in rows:
            row['items'] = json.loads(row['items'] or '[]')
        return ok(rows)

    data = request_data()
    name = clean(data.get('name'), 120)
    phone = clean(data.get('phone'), 32)
    otype = 'Delivery' if data.get('type') == 'Delivery' else 'Pickup'
    address = clean(data.get('address'), 255)
    time = clean(data.get('time'), 80)
    note = clean(data.get('note'), 500)
    items = data.get('items') or []
    # delivery zone, priced server-side: Nairobi free, outside Nairobi flat fee
    zone = 'outside' if clean(data.get('delivery_zone'), 20) == 'outside' else 'nairobi'
    delivery_fee = DELIVERY_FEE_OUTSIDE if (otype == 'Delivery' and zone == 'outside') else 0

    if not name:
        return err('Please enter your name.', 422)
    if not phone or not digits_phone(phone):
        return err('Please enter a valid phone number.', 422)
    if otype == 'Delivery' and not address:
        return err('Please enter a delivery address.', 422)

    # Price items server-side from the products table (never trust client prices)
    skus = [clean(it.get('id'), 60) for it in items if isinstance(it, dict)]
    skus = [s for s in skus if s]
    catalog = {}
    if skus:
        placeholders = ','.join(['%s'] * len(skus))
        rows = db.query_all(
            f'SELECT sku, name, price FROM products WHERE active = 1 AND sku IN ({placeholders})',
            skus)
        catalog = {r['sku']: r for r in rows}

    clean_items = []
    total = 0
    for it in items[:50]:
        if not isinstance(it, dict):
            continue
        sku = clean(it.get('id'), 60)
        try:
            qty = int(it.get('qty') or 0)
        except (TypeError, ValueError):
            continue
        qty = min(max(qty, 1), 99)  # sane clamp
        if not sku or sku not in catalog:
            continue
        product = catalog[sku]
        clean_items.append({
            'sku': sku,
            'name': product['name'],
            'qty': qty,
            'price': int(product['price']),
        })
        total += int(product['price']) * qty
    if not clean_items:
        return err('Your cart is empty.', 422)

    # the delivery fee is added to the server-computed items total
    total += delivery_fee

    ref = ''.join(c for c in str(data.get('ref') or '') if c.isalnum() or c == '-')

    def ref_exists(r):
        return db.query_one('SELECT 1 FROM orders WHERE ref = %s LIMIT 1', (r,)) is not None

    if not ref or ref_exists(ref):
        for _ in range(5):
            ref = 'SC-' + datetime.now().strftime('%y%m') + '-' + pysecrets.token_hex(3).upper()
            if not ref_exists(ref):
                break

    db.execute(
        'INSERT INTO orders (ref, name, phone, type, address, preferred_time, note, items, total, '
        'delivery_zone, delivery_fee) '
        'VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)',
        (ref, name, phone, otype, address, time, note, json.dumps(clean_items),
         total, zone, delivery_fee))
    # Upsert customer by phone
    db.execute(
        'INSERT INTO customers (phone, name, address) VALUES (%s, %s, %s) '
        'ON DUPLICATE KEY UPDATE name = VALUES(name), address = VALUES(address)',
        (phone, name, address))

    return ok({'ref': ref, 'total': total, 'delivery_fee': delivery_fee,
               'delivery_zone': zone}, 201)


@app.route('/api/order', methods=['GET', 'POST'])
def order():

    if request.method == 'GET':
        ref = clean(request.args.get('ref'), 20)
        if not ref:
            return err('Missing order reference.', 422)
        row = db.query_one(
            'SELECT ref, name, phone, type, address, preferred_time AS time, note, '
            'items, total, delivery_zone, delivery_fee, status, payment_status, createdAt '
            'FROM orders WHERE ref = %s LIMIT 1', (ref,))
        if not row:
            return err('Order not found.', 404)
        row['items'] = json.loads(row['items'] or '[]')
        return ok(row)

    data = request_data()
    ref = clean(data.get('ref'), 20)
    status = clean(data.get('status'), 20)
    if not ref or status not in ORDER_STATUSES:
        return err('Invalid request.', 422)
    db.execute('UPDATE orders SET status = %s WHERE ref = %s', (status, ref))
    # Admin dashboard posts HTML forms; API clients get JSON back
    if (request.headers.get('Content-Type') or '').startswith('application/x-www-form-urlencoded'):
        return redirect('/admin?saved=1')
    return ok({'ref': ref, 'status': status})


# ---------- inquiries ----------
@app.route('/api/inquiries', methods=['GET', 'POST'])
def inquiries():

    if request.method == 'GET':
        rows = db.query_all(
            'SELECT id, name, phone, occasion, date_needed AS dateNeeded, '
            'details, status, createdAt FROM inquiries ORDER BY id DESC LIMIT 200')
        return ok(rows)

    data = request_data()
    if data.get('id') and data.get('status'):
        status = clean(data.get('status'), 20)
        if status not in INQUIRY_STATUSES:
            return err('Invalid request.', 422)
        db.execute('UPDATE inquiries SET status = %s WHERE id = %s', (status, int(data['id'])))
        if 'application/json' in (request.headers.get('Accept') or ''):
            return ok({'id': int(data['id']), 'status': status})
        return redirect('/admin?saved=1')

    name = clean(data.get('name'), 120)
    phone = clean(data.get('phone'), 32)
    occasion = clean(data.get('occasion'), 60)
    date = clean(data.get('date'), 20)
    details = clean(data.get('details'), 2000)
    if not name:
        return err('Please enter your name.', 422)
    if not phone or not digits_phone(phone):
        return err('Please enter a valid phone number.', 422)
    if not details:
        return err('Please tell us about the cake you need.', 422)
    date_needed = date if len(date) == 10 and date[4] == '-' and date[7] == '-' else None
    db.execute(
        'INSERT INTO inquiries (name, phone, occasion, date_needed, details) '
        'VALUES (%s, %s, %s, %s, %s)',
        (name, phone, occasion, date_needed, details))
    return ok([], 201)


# ---------- newsletter ----------
@app.route('/api/newsletter', methods=['POST'])
def newsletter():

    data = request_data()
    contact = clean(data.get('contact'), 190)
    is_email = '@' in contact and '.' in contact.split('@')[-1]
    raw = contact.replace(' ', '').replace('-', '')
    is_phone = raw.startswith('+') and len(raw.lstrip('+')) >= 9 and raw.lstrip('+').isdigit()
    if not is_email and not is_phone:
        return err('Please enter a valid phone number or email.', 422)
    db.execute(
        'INSERT INTO newsletter (contact) VALUES (%s) '
        'ON DUPLICATE KEY UPDATE contact = VALUES(contact)', (contact,))
    return ok([], 201)


# ---------- M-Pesa ----------
def _pay(order_ref):

    row = db.query_one(
        'SELECT ref, name, phone, total, status, payment_status '
        'FROM orders WHERE ref = %s LIMIT 1', (order_ref,))
    return row


def _complete_payment(pay_id, status, receipt, result_desc):
    """Mark a payment done and keep the order's payment_status in sync."""
    db.execute(
        'UPDATE payments SET status = %s, mpesa_receipt = %s, result_desc = %s '
        'WHERE id = %s', (status, receipt, result_desc, pay_id))
    if status != 'success':
        return
    row = db.query_one('SELECT order_ref FROM payments WHERE id = %s', (pay_id,))
    if row:
        db.execute("UPDATE orders SET payment_status = 'paid' WHERE ref = %s",
                   (row['order_ref'],))


@app.route('/api/mpesa/stkpush', methods=['POST'])
def mpesa_stk_push():
    mode = mpesa.mode()
    if mode == 'live' and not mpesa.configured():
        return err('M-Pesa is not configured yet (see backend/.env.example).', 501)
    data = request_data()
    order_ref = clean(data.get('ref'), 20)
    order = _pay(order_ref)
    if not order:
        return err('Order not found.', 404)
    if order['payment_status'] == 'paid':
        return err('This order is already paid.', 400)
    phone = mpesa.normalize_phone(order['phone'])
    if len(phone) != 12 or not phone.startswith('254'):
        return err('The phone number on this order is not a valid M-Pesa number.', 422)
    amount = int(order['total'])
    if amount <= 0:
        return err('Order amount is invalid.', 422)
    # Don't stack prompts if one is already waiting (wifi double-tap, refresh)
    pending = db.query_one(
        "SELECT 1 FROM payments WHERE order_ref = %s AND status = 'pending' "
        "AND created_at > (NOW() - INTERVAL 5 MINUTE) LIMIT 1", (order_ref,))
    if pending:
        return err('A payment request for this order is already in progress.', 429)
    db.execute(
        'INSERT INTO payments (order_ref, phone, amount) VALUES (%s, %s, %s)',
        (order_ref, phone, amount))
    try:
        result = (mpesa.simulate_push(phone, amount, order_ref) if mode == 'simulate'
                  else mpesa.stk_push(phone, amount, order_ref))
    except Exception as exc:  # network/Daraja errors
        db.execute(
            'UPDATE payments SET status = %s WHERE order_ref = %s ORDER BY id DESC LIMIT 1',
            ('failed', order_ref))
        return err('Could not reach M-Pesa: ' + str(exc), 502)
    db.execute(
        'UPDATE payments SET checkout_request_id = %s, merchant_request_id = %s '
        'WHERE order_ref = %s ORDER BY id DESC LIMIT 1',
        (result.get('CheckoutRequestID'), result.get('MerchantRequestID'), order_ref))
    db.execute("UPDATE orders SET payment_status = 'pending' WHERE ref = %s AND payment_status = 'unpaid'",
               (order_ref,))
    return ok({
        'ref': order_ref,
        'status': 'pending',
        'checkout_request_id': result.get('CheckoutRequestID'),
        'mode': mode,
        'message': ('Simulator: prompt sent. The payment confirms by itself in a few seconds.'
                    if mode == 'simulate' else
                    'Check your phone for the M-Pesa prompt and enter your PIN.'),
    })


@app.route('/api/mpesa/callback', methods=['POST'])
def mpesa_callback():

    body = request.get_json(silent=True) or {}
    cb = mpesa.parse_callback(body)
    cr_id = cb.get('checkout_request_id')
    if not cr_id:
        return jsonify({'ResultCode': 0, 'ResultDesc': 'Accepted'})
    row = db.query_one('SELECT id FROM payments WHERE checkout_request_id = %s LIMIT 1', (cr_id,))
    if not row:
        return jsonify({'ResultCode': 0, 'ResultDesc': 'Accepted'})
    success = str(cb.get('result_code')) == '0'
    db.execute(
        'UPDATE payments SET result_code = %s, result_desc = %s WHERE id = %s',
        (cb.get('result_code'), cb.get('result_desc'), row['id']))
    _complete_payment(row['id'], 'success' if success else 'failed',
                      cb.get('receipt') or '', cb.get('result_desc') or '')
    return jsonify({'ResultCode': 0, 'ResultDesc': 'Accepted'})


@app.route('/api/mpesa/status', methods=['GET'])
def mpesa_status():
    ref = clean(request.args.get('ref'), 20)
    pay = db.query_one(
        'SELECT id, checkout_request_id, status, mpesa_receipt, result_desc, created_at '
        'FROM payments WHERE order_ref = %s ORDER BY id DESC LIMIT 1', (ref,))

    if pay and pay['status'] == 'pending':
        cr_id = pay['checkout_request_id'] or ''
        # Simulator: settles by itself a few seconds after the "prompt"
        if mpesa.mode() == 'simulate' and cr_id.startswith('SIM-'):
            age = (datetime.now() - pay['created_at']).total_seconds()
            if age >= 6:
                _complete_payment(pay['id'], 'success', mpesa.simulate_receipt(),
                                  'Simulated payment received')
        # Live mode: ask Daraja directly, so no public callback URL is required
        elif mpesa.mode() == 'live' and cr_id and not cr_id.startswith('SIM-'):
            try:
                q = mpesa.stk_query(cr_id)
                rc = str(q.get('ResultCode'))
                if rc == '0':
                    _complete_payment(pay['id'], 'success',
                                      q.get('MpesaReceiptNumber') or '',
                                      q.get('ResultDesc') or '')
                elif rc in ('1', '1032', '2001'):  # failed / cancelled / wrong PIN
                    _complete_payment(pay['id'], 'failed', '',
                                      q.get('ResultDesc') or '')
                # otherwise still processing — the poll tries again
            except Exception:
                pass  # Daraja unreachable right now; keep the payment pending

    order = db.query_one('SELECT payment_status FROM orders WHERE ref = %s', (ref,))
    pay = db.query_one(
        'SELECT status, mpesa_receipt, result_desc FROM payments WHERE order_ref = %s '
        'ORDER BY id DESC LIMIT 1', (ref,))
    return ok({
        'ref': ref,
        'payment_status': order['payment_status'] if order else None,
        'payment': pay,
        'mode': mpesa.mode(),
    })


# ---------- notifications ----------
@app.route('/api/orders/track', methods=['GET'])
def order_track():
    ref = clean(request.args.get('ref'), 20)
    phone = clean(request.args.get('phone'), 32)
    if ref == '':
        return err('Enter your order reference.', 422)
    row = db.query_one(
        'SELECT ref, name, phone, type, status, payment_status, total, delivery_zone, '
        'delivery_fee, createdAt FROM orders WHERE ref = %s LIMIT 1', (ref,))
    if not row:
        return err('No order found with that reference.', 404)
    given = preg_digits(phone)
    if given != '' and preg_digits(row['phone']) != given:
        return err('The phone number does not match this order.', 403)
    payment = db.query_one(
        'SELECT mpesa_receipt, result_desc, status, created_at FROM payments '
        'WHERE order_ref = %s ORDER BY id DESC LIMIT 1', (ref,))
    return ok({
        'ref': row['ref'],
        'name': row['name'],
        'type': row['type'],
        'status': row['status'],
        'payment_status': row['payment_status'],
        'total': row['total'],
        'delivery_zone': row['delivery_zone'],
        'delivery_fee': row['delivery_fee'],
        'createdAt': row['createdAt'],
        'payment': payment,
    })


@app.route('/api/config', methods=['GET'])
def public_config():
    return ok({'delivery_fee_outside': DELIVERY_FEE_OUTSIDE})


@app.route('/api/notifications', methods=['GET'])
def notifications():
    items = []
    # products added in the last 7 days
    rows = db.query_all(
        'SELECT sku, name, price, createdAt FROM products '
        'WHERE active = 1 AND createdAt > (NOW() - INTERVAL 7 DAY) '
        'ORDER BY id DESC LIMIT 5')
    for r in rows:
        items.append({
            'id': 'new-' + r['sku'],
            'title': 'New on the menu: ' + r['name'],
            'text': 'KES ' + str(int(r['price'])) + ' - order while it is fresh.',
            'type': 'new',
            'when': str(r['createdAt']),
        })
    special = db.query_one(
        "SELECT name, price FROM products WHERE active = 1 AND category = 'cake' "
        'ORDER BY price DESC LIMIT 1')
    if special:
        items.append({
            'id': 'special-weekly',
            'title': "This week's special: " + special['name'],
            'text': 'KES ' + str(int(special['price'])) + ' - a customer favourite.',
            'type': 'special',
            'when': '',
        })
    items.append({
        'id': 'note-delivery',
        'title': 'Same-day delivery in Nairobi',
        'text': 'Order before 4 PM for delivery today, or pick up at Kimathi Street.',
        'type': 'note',
        'when': '',
    })
    return ok(items)


# ---------- admin ----------
def is_admin():
    return bool(session.get('admin'))


def csrf_token():
    if 'csrf' not in session:
        session['csrf'] = pysecrets.token_hex(32)
    return session['csrf']


def check_csrf():
    import hmac
    sent = request.form.get('_csrf', '')
    stored = session.get('csrf', '')
    return bool(sent) and bool(stored) and hmac.compare_digest(sent, stored)


def admin_deny():
    if request.path.startswith('/api/'):
        return err('Not authorized', 403)
    return redirect('/admin/login')


def admin_nav(active):
    return [('Overview', '/admin', 'overview'),
            ('Orders', '/admin/orders', 'orders'),
            ('Purchases', '/admin/purchases', 'purchases'),
            ('Inquiries', '/admin/inquiries', 'inquiries'),
            ('Products', '/admin/products', 'products'),
            ('Newsletter', '/admin/newsletter', 'newsletter')]


def admin_stats():
    return {
        'orders_today': db.query_one('SELECT COUNT(*) c FROM orders WHERE DATE(createdAt) = CURDATE()')['c'],
        'orders_pending': db.query_one("SELECT COUNT(*) c FROM orders WHERE status = 'pending'")['c'],
        'revenue_today': db.query_one(
            "SELECT COALESCE(SUM(total),0) s FROM orders WHERE payment_status = 'paid' AND DATE(createdAt) = CURDATE()")['s'],
        'revenue_week': db.query_one(
            "SELECT COALESCE(SUM(total),0) s FROM orders WHERE payment_status = 'paid' "
            "AND YEARWEEK(createdAt) = YEARWEEK(CURDATE())")['s'],
        'collected_today': db.query_one(
            "SELECT COALESCE(SUM(amount),0) s FROM payments WHERE status = 'success' AND DATE(created_at) = CURDATE()")['s'],
        'collected_all': db.query_one(
            "SELECT COALESCE(SUM(amount),0) s FROM payments WHERE status = 'success'")['s'],
        'inquiries_new': db.query_one("SELECT COUNT(*) c FROM inquiries WHERE status = 'new'")['c'],
        'subscribers': db.query_one('SELECT COUNT(*) c FROM newsletter')['c'],
        'products_live': db.query_one('SELECT COUNT(*) c FROM products WHERE active = 1')['c'],
    }


@app.route('/admin/login', methods=['GET', 'POST'])
def admin_login():
    error = None
    if request.method == 'POST':
        if check_csrf() and check_password_hash(ADMIN_PASSWORD_HASH, request.form.get('password', '')):
            session['admin'] = True
            return redirect('/admin')
        error = 'Wrong password. Please try again.'
    return render_template('admin/login.html', csrf=csrf_token(), error=error)


@app.route('/admin/logout', methods=['GET', 'POST'])
def admin_logout():
    session.pop('admin', None)
    return redirect('/admin/login')


@app.route('/admin')
def admin_overview():
    if not is_admin():
        return redirect('/admin/login')
    orders = db.query_all(
        'SELECT ref, name, total, status, payment_status, createdAt '
        'FROM orders ORDER BY id DESC LIMIT 5')
    return render_template('admin/overview.html', nav=admin_nav('overview'), active='overview',
                           stats=admin_stats(), orders=orders, csrf=csrf_token(),
                           saved=request.args.get('saved'))


@app.route('/admin/orders')
def admin_orders():
    if not is_admin():
        return redirect('/admin/login')
    q = clean(request.args.get('q', ''), 60)
    status = clean(request.args.get('status', ''), 20)
    sql = ('SELECT ref, name, phone, type, address, preferred_time AS time, note, '
           'items, total, delivery_zone, delivery_fee, status, payment_status, createdAt FROM orders')
    where, params = [], []
    if q:
        where.append('(ref LIKE %s OR name LIKE %s OR phone LIKE %s)')
        params += ['%' + q + '%', '%' + q + '%', '%' + q + '%']
    if status and status in ORDER_STATUSES:
        where.append('status = %s')
        params.append(status)
    if where:
        sql += ' WHERE ' + ' AND '.join(where)
    sql += ' ORDER BY id DESC LIMIT 200'
    rows = db.query_all(sql, params)
    for o in rows:
        o['items'] = json.loads(o['items'] or '[]')
    return render_template('admin/orders.html', nav=admin_nav('orders'), active='orders', orders=rows,
                           order_statuses=ORDER_STATUSES, q=q, status=status,
                           csrf=csrf_token(), saved=request.args.get('saved'),
                           error=request.args.get('error'))


@app.route('/admin/purchases')
def admin_purchases():
    if not is_admin():
        return redirect('/admin/login')
    q = clean(request.args.get('q', ''), 60)
    result = clean(request.args.get('result', ''), 20)
    sql = ('SELECT p.id, p.order_ref, p.mpesa_receipt, p.phone, p.amount, p.status, '
           'p.result_desc, p.created_at, o.name '
           'FROM payments p LEFT JOIN orders o ON o.ref = p.order_ref')
    where, params = [], []
    if q:
        where.append('(p.order_ref LIKE %s OR p.mpesa_receipt LIKE %s OR p.phone LIKE %s OR o.name LIKE %s)')
        params += ['%' + q + '%', '%' + q + '%', '%' + q + '%', '%' + q + '%']
    if result in ('success', 'failed', 'pending'):
        where.append('p.status = %s')
        params.append(result)
    if where:
        sql += ' WHERE ' + ' AND '.join(where)
    sql += ' ORDER BY p.id DESC LIMIT 200'
    rows = db.query_all(sql, params)
    totals = db.query_one(
        "SELECT COALESCE(SUM(amount),0) collected, "
        "SUM(CASE WHEN status='success' THEN 1 ELSE 0 END) ok, "
        "SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END) failed "
        "FROM payments"
    ) or {'collected': 0, 'ok': 0, 'failed': 0}
    return render_template('admin/purchases.html', nav=admin_nav('purchases'), active='purchases',
                           purchases=rows, q=q, result=result, totals=totals,
                           csrf=csrf_token())


@app.route('/admin/inquiries')
def admin_inquiries():
    if not is_admin():
        return redirect('/admin/login')
    rows = db.query_all(
        'SELECT id, name, phone, occasion, date_needed AS dateNeeded, '
        'details, status, createdAt FROM inquiries ORDER BY id DESC LIMIT 200')
    return render_template('admin/inquiries.html', nav=admin_nav('inquiries'), active='inquiries',
                           inquiries=rows, inquiry_statuses=INQUIRY_STATUSES,
                           csrf=csrf_token(), saved=request.args.get('saved'))


@app.route('/admin/products')
def admin_products():
    if not is_admin():
        return redirect('/admin/login')
    rows = db.query_all(
        'SELECT id, sku, name, category, description, price, image, badge, active '
        'FROM products ORDER BY active DESC, id DESC')
    return render_template('admin/products.html', nav=admin_nav('products'), active='products',
                           products=rows, csrf=csrf_token(),
                           saved=request.args.get('saved'), error=request.args.get('error'))


@app.route('/admin/newsletter')
def admin_newsletter():
    if not is_admin():
        return redirect('/admin/login')
    rows = db.query_all('SELECT id, contact, createdAt FROM newsletter ORDER BY id DESC LIMIT 500')
    return render_template('admin/newsletter.html', nav=admin_nav('newsletter'), active='newsletter',
                           subscribers=rows, csrf=csrf_token(),
                           saved=request.args.get('saved'))


# ---------- admin actions (session + CSRF protected) ----------
def admin_action(view, **kw):
    if not is_admin():
        return admin_deny()
    if not check_csrf():
        return (err('Invalid CSRF token', 403) if request.path.startswith('/api/')
                else redirect(view + '?error=Invalid%20request.'))
    return None


@app.route('/admin/orders/status', methods=['POST'])
def admin_order_status():
    guard = admin_action('/admin/orders')
    if guard:
        return guard
    ref = clean(request.form.get('ref'), 20)
    status = clean(request.form.get('status'), 20)
    if ref and status in ORDER_STATUSES:
        db.execute('UPDATE orders SET status = %s WHERE ref = %s', (status, ref))
        return redirect('/admin/orders?saved=1')
    return redirect('/admin/orders?error=Invalid%20request.')


@app.route('/admin/orders/mark-paid', methods=['POST'])
def admin_order_mark_paid():
    guard = admin_action('/admin/orders')
    if guard:
        return guard
    ref = clean(request.form.get('ref'), 20)
    order = db.query_one('SELECT ref, phone, total FROM orders WHERE ref = %s', (ref,))
    if not order:
        return redirect('/admin/orders?error=Order%20not%20found.')
    db.execute("UPDATE orders SET payment_status = 'paid' WHERE ref = %s", (ref,))
    receipt = 'MANUAL-' + pysecrets.token_hex(3).upper()
    db.execute(
        'INSERT INTO payments (order_ref, checkout_request_id, merchant_request_id, '
        'phone, amount, status, mpesa_receipt, result_desc) '
        'VALUES (%s, %s, %s, %s, %s, %s, %s, %s)',
        (ref, receipt, receipt, order['phone'], int(order['total']), 'success',
         receipt, 'Marked paid in admin'))
    return redirect('/admin/orders?saved=1')


@app.route('/admin/inquiries/status', methods=['POST'])
def admin_inquiry_status():
    guard = admin_action('/admin/inquiries')
    if guard:
        return guard
    try:
        inquiry_id = int(request.form.get('id', 0))
    except ValueError:
        inquiry_id = 0
    status = clean(request.form.get('status'), 20)
    if inquiry_id > 0 and status in INQUIRY_STATUSES:
        db.execute('UPDATE inquiries SET status = %s WHERE id = %s', (status, inquiry_id))
        return redirect('/admin/inquiries?saved=1')
    return redirect('/admin/inquiries?error=Invalid%20request.')


@app.route('/admin/products/save', methods=['POST'])
def admin_product_save():
    guard = admin_action('/admin/products')
    if guard:
        return guard
    product_id = clean(request.form.get('id'), 10)
    name = clean(request.form.get('name'), 160)
    sku = clean(request.form.get('sku'), 60)
    category = clean(request.form.get('category'), 20)
    description = clean(request.form.get('description'), 1000)
    image = clean(request.form.get('image'), 255)
    badge = clean(request.form.get('badge'), 40)
    try:
        price = int(round(float(request.form.get('price', 0))))
    except (TypeError, ValueError):
        price = 0
    if not name or not sku or price <= 0 or category not in ('bread', 'pastry', 'cake', 'cookies'):
        return redirect('/admin/products?error=Fill%20all%20fields%20correctly.')
    try:
        if product_id:
            db.execute(
                'UPDATE products SET sku=%s, name=%s, category=%s, description=%s, '
                'price=%s, image=%s, badge=%s WHERE id=%s',
                (sku, name, category, description, price, image, badge, int(product_id)))
        else:
            db.execute(
                'INSERT INTO products (sku, name, category, description, price, image, badge) '
                'VALUES (%s, %s, %s, %s, %s, %s, %s)',
                (sku, name, category, description, price, image, badge))
    except Exception:
        return redirect('/admin/products?error=That%20SKU%20already%20exists.')
    return redirect('/admin/products?saved=1')


@app.route('/admin/products/toggle', methods=['POST'])
def admin_product_toggle():
    guard = admin_action('/admin/products')
    if guard:
        return guard
    product_id = clean(request.form.get('id'), 10)
    if product_id:
        db.execute('UPDATE products SET active = 1 - active WHERE id = %s', (int(product_id),))
        return redirect('/admin/products?saved=1')
    return redirect('/admin/products?error=Invalid%20request.')


@app.route('/admin/products/delete', methods=['POST'])
def admin_product_delete():
    guard = admin_action('/admin/products')
    if guard:
        return guard
    product_id = clean(request.form.get('id'), 10)
    if product_id:
        db.execute('DELETE FROM products WHERE id = %s', (int(product_id),))
        return redirect('/admin/products?saved=1')
    return redirect('/admin/products?error=Invalid%20request.')


@app.route('/admin/newsletter/export', methods=['GET'])
def admin_newsletter_export():
    if not is_admin():
        return redirect('/admin/login')
    rows = db.query_all('SELECT contact, createdAt FROM newsletter ORDER BY id DESC')
    lines = ['contact,signed_up']
    for r in rows:
        lines.append('"%s",%s' % (str(r['contact']).replace('"', '""'), r['createdAt']))
    return app.response_class(
        response='\n'.join(lines) + '\n',
        mimetype='text/csv',
        headers={'Content-Disposition': 'attachment; filename=crustycrumb-newsletter.csv'})


@app.route('/admin/newsletter/delete', methods=['POST'])
def admin_newsletter_delete():
    guard = admin_action('/admin/newsletter')
    if guard:
        return guard
    sub_id = clean(request.form.get('id'), 10)
    if sub_id:
        db.execute('DELETE FROM newsletter WHERE id = %s', (int(sub_id),))
        return redirect('/admin/newsletter?saved=1')
    return redirect('/admin/newsletter?error=Invalid%20request.')


if __name__ == '__main__':
    app.run(host=BIND_HOST, port=BIND_PORT, debug=os.environ.get('FLASK_DEBUG', '1') == '1')