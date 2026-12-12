@echo off
cd /d "%~dp0"
echo Starting CrustyCrumb Bakery (Flask) at http://127.0.0.1:5000
echo Admin dashboard: http://127.0.0.1:5000/admin
where python >nul 2>nul || (
  echo Python is not on PATH. Install Python 3 from python.org and retry.
  pause & exit /b 1
)
python -c "import flask, pymysql" 2>nul || (
  echo Missing packages. Run this once:
  echo     pip install -r backend\requirements.txt
  pause & exit /b 1
)
python -c "import pymysql; pymysql.connect(host='localhost', user='root', password='', database='crustycrumb')" 2>nul || (
  echo.
  echo ============================================================
  echo  MySQL is not running or the 'crustycrumb' database is missing.
  echo  1^) Open the XAMPP Control Panel and click Start next to MySQL
  echo  2^) Make sure you imported backend\sql\schema.sql once
  echo     ^(phpMyAdmin at http://localhost/phpmyadmin -^> Import^)
  echo ============================================================
  echo.
  pause & exit /b 1
)
python backend\app.py
pause