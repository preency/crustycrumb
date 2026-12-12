# CrustyCrumb Bakery

CrustyCrumb is a neighborhood bakery in Nairobi. This is their site: browse the
menu, order for pickup or delivery, pay with M-Pesa, and reach us on WhatsApp.

## Stack

- **Frontend** — plain HTML, CSS and JavaScript. Multi-page, no framework and
  no build step. Product and section photography loads at runtime.
- **Backend** — Python (Flask) on MySQL. It serves the site and the JSON API
  behind it: products, orders, cake inquiries, the newsletter and M-Pesa
  payments, plus the admin dashboard.
- **Payments** — Safaricom M-Pesa (Daraja, STK push).
- **Works offline** — installable as an app; orders placed without a
  connection are queued on the device and sent when it returns.

## Running it

You need Python 3, MySQL (XAMPP is fine) and `backend/requirements.txt`.

1. Create the database and import the SQL in `backend/sql/` — the exact
   commands are in `backend/README.md`.
2. Copy `backend/.env.example` to `backend/.env` and fill in your values.
3. Start it:

```powershell
python backend\app.py
```

4. Open http://127.0.0.1:5000 — the admin dashboard is at /admin.

## Admin

/admin is the day-to-day view: orders, payments, cake inquiries, the menu
itself (add, edit, hide products) and the newsletter list.

## Worth knowing

- M-Pesa starts in a simulator mode so the payment flow can be tried without
  real credentials. Set `MPESA_SIMULATE=0` and add your Daraja keys to go live.
- Delivery inside Nairobi is free; outside Nairobi carries a flat fee.