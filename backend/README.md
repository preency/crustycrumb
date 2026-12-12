# CrustyCrumb backend

Python (Flask) on MySQL. It serves the site and the JSON API the pages use —
products, orders, cake inquiries, the newsletter and M-Pesa payments — and the
admin dashboard at `/admin`.

## Files

| File | Role |
| --- | --- |
| `app.py` | routes: site, API, M-Pesa, admin |
| `db.py` | MySQL helpers |
| `mpesa.py` | Safaricom Daraja client |
| `sql/*.sql` | database schema, seeds and migrations |
| `templates/admin/` | admin dashboard pages |
| `.env.example` | copy to `.env` — database, M-Pesa and admin settings |

## Setup

```powershell
pip install -r requirements.txt
copy .env.example .env   :: then edit .env with your values
```

Create the database and import the schema (also seeds the menu):

```powershell
C:\xampp\mysql\bin\mysql.exe -u root -e "CREATE DATABASE crustycrumb CHARACTER SET utf8mb4"
C:\xampp\mysql\bin\mysql.exe -u root crustycrumb -e "source sql/schema.sql"
C:\xampp\mysql\bin\mysql.exe -u root crustycrumb -e "source sql/seed-images.sql"
C:\xampp\mysql\bin\mysql.exe -u root crustycrumb -e "source sql/schema-payments.sql"
C:\xampp\mysql\bin\mysql.exe -u root crustycrumb -e "source sql/schema-delivery.sql"
```

Then run it:

```powershell
python app.py
```

Open http://127.0.0.1:5000 (site) and http://127.0.0.1:5000/admin (dashboard).

## Going live

- Set a real `SECRET_KEY`, `ADMIN_PASSWORD` and database credentials in `.env`.
- Switch `MPESA_ENV` to `production` with your live Daraja credentials and set
  `MPESA_SIMULATE=0`.
- Put Nginx (or another web server) in front and use a real domain.