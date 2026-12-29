import csv
import io
import math
import os
import sqlite3
from contextlib import closing
from datetime import datetime
from flask import Flask, Response, jsonify, render_template, request

# Initialize Flask application (serve public/ at root for local parity with Vercel)
app = Flask(__name__, static_folder="public", static_url_path="")

# Store SQLite in /tmp on Vercel when DATABASE_URL is not set; otherwise local directory
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
if os.environ.get("VERCEL") and not os.environ.get("DATABASE_URL"):
    DB_PATH = "/tmp/studytrack.db"
else:
    DB_PATH = os.path.join(BASE_DIR, "studytrack.db")

# Allowed values for transaction validation
VALID_TYPES = {"expense", "income"}
VALID_CATEGORIES = {
    "Food",
    "Travel",
    "Hostel",
    "Study",
    "Entertainment",
    "Allowance",
    "Other",
}


def get_connection():
    """Create a SQLite connection with dictionary-like row access."""
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    """Create required tables and insert default settings if they do not exist."""
    with closing(get_connection()) as conn:
        with conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS transactions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT NOT NULL,
                    amount REAL NOT NULL CHECK(amount > 0),
                    type TEXT NOT NULL CHECK(type IN ('expense', 'income')),
                    category TEXT NOT NULL,
                    date TEXT NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS settings (
                    id INTEGER PRIMARY KEY CHECK(id = 1),
                    monthly_budget REAL NOT NULL DEFAULT 10000
                )
                """
            )
            conn.execute(
                "INSERT OR IGNORE INTO settings (id, monthly_budget) VALUES (1, 10000)"
            )


def validate_transaction_payload(data):
    """Validate incoming JSON for creating or updating a transaction."""
    if not isinstance(data, dict):
        return None, "Invalid JSON payload."

    title = str(data.get("title", "")).strip()
    if not title:
        return None, "Title is required."

    # Validate positive finite numeric amount
    try:
        amount = float(data.get("amount"))
    except (TypeError, ValueError):
        return None, "Amount must be a valid number."

    if not math.isfinite(amount) or amount <= 0:
        return None, "Amount must be greater than 0."

    tx_type = str(data.get("type", "")).strip().lower()
    if tx_type not in VALID_TYPES:
        return None, "Type must be either 'expense' or 'income'."

    category = str(data.get("category", "")).strip()
    if category not in VALID_CATEGORIES:
        return None, "Please select a valid category."

    date_str = str(data.get("date", "")).strip()
    try:
        datetime.strptime(date_str, "%Y-%m-%d")
    except ValueError:
        return None, "Date must be in YYYY-MM-DD format."

    return {
        "title": title,
        "amount": round(amount, 2),
        "type": tx_type,
        "category": category,
        "date": date_str,
    }, None


# Ensure database is initialized on module load
init_db()


@app.route("/")
def index():
    """Render the single-page StudyTrack dashboard."""
    return render_template("index.html")


@app.route("/api/transactions", methods=["GET"])
def get_transactions():
    """Return all transactions ordered by newest date first, with optional filters."""
    search = request.args.get("search", "").strip()
    category = request.args.get("category", "").strip()

    query = "SELECT id, title, amount, type, category, date, created_at FROM transactions WHERE 1=1"
    params = []

    if search:
        query += " AND LOWER(title) LIKE LOWER(?)"
        params.append(f"%{search}%")

    if category and category != "All":
        query += " AND category = ?"
        params.append(category)

    query += " ORDER BY date DESC, id DESC"

    try:
        with closing(get_connection()) as conn:
            rows = conn.execute(query, params).fetchall()
            return jsonify([dict(row) for row in rows]), 200
    except sqlite3.Error as exc:
        return jsonify({"error": f"Database error: {exc}"}), 500


@app.route("/api/transactions", methods=["POST"])
def create_transaction():
    """Create a new expense or income transaction."""
    data = request.get_json(silent=True)
    cleaned, error = validate_transaction_payload(data)
    if error:
        return jsonify({"error": error}), 400

    try:
        with closing(get_connection()) as conn:
            with conn:
                cursor = conn.execute(
                    """
                    INSERT INTO transactions (title, amount, type, category, date)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (
                        cleaned["title"],
                        cleaned["amount"],
                        cleaned["type"],
                        cleaned["category"],
                        cleaned["date"],
                    ),
                )
                created = conn.execute(
                    "SELECT id, title, amount, type, category, date, created_at FROM transactions WHERE id = ?",
                    (cursor.lastrowid,),
                ).fetchone()
            return jsonify(dict(created)), 201
    except sqlite3.Error as exc:
        return jsonify({"error": f"Database error: {exc}"}), 500


@app.route("/api/transactions/<int:tx_id>", methods=["PUT"])
def update_transaction(tx_id):
    """Update an existing transaction by ID."""
    data = request.get_json(silent=True)
    cleaned, error = validate_transaction_payload(data)
    if error:
        return jsonify({"error": error}), 400

    try:
        with closing(get_connection()) as conn:
            with conn:
                cursor = conn.execute(
                    """
                    UPDATE transactions
                    SET title = ?, amount = ?, type = ?, category = ?, date = ?
                    WHERE id = ?
                    """,
                    (
                        cleaned["title"],
                        cleaned["amount"],
                        cleaned["type"],
                        cleaned["category"],
                        cleaned["date"],
                        tx_id,
                    ),
                )
                if cursor.rowcount == 0:
                    return jsonify({"error": "Transaction not found."}), 404

                updated = conn.execute(
                    "SELECT id, title, amount, type, category, date, created_at FROM transactions WHERE id = ?",
                    (tx_id,),
                ).fetchone()
            return jsonify(dict(updated)), 200
    except sqlite3.Error as exc:
        return jsonify({"error": f"Database error: {exc}"}), 500


@app.route("/api/transactions/<int:tx_id>", methods=["DELETE"])
def delete_transaction(tx_id):
    """Delete an existing transaction by ID."""
    try:
        with closing(get_connection()) as conn:
            with conn:
                cursor = conn.execute(
                    "DELETE FROM transactions WHERE id = ?", (tx_id,)
                )
                if cursor.rowcount == 0:
                    return jsonify({"error": "Transaction not found."}), 404
            return jsonify({"message": "Transaction deleted.", "id": tx_id}), 200
    except sqlite3.Error as exc:
        return jsonify({"error": f"Database error: {exc}"}), 500


@app.route("/api/summary", methods=["GET"])
def get_summary():
    """Return budget KPIs and expense breakdown by category."""
    try:
        with closing(get_connection()) as conn:
            budget_row = conn.execute(
                "SELECT monthly_budget FROM settings WHERE id = 1"
            ).fetchone()
            monthly_budget = float(budget_row["monthly_budget"]) if budget_row else 10000.0

            totals_row = conn.execute(
                """
                SELECT
                    COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS total_income,
                    COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS total_expense,
                    COUNT(*) AS total_transactions
                FROM transactions
                """
            ).fetchone()

            total_income = round(float(totals_row["total_income"]), 2)
            total_expense = round(float(totals_row["total_expense"]), 2)
            total_transactions = int(totals_row["total_transactions"])
            remaining_balance = round(monthly_budget + total_income - total_expense, 2)

            breakdown_rows = conn.execute(
                """
                SELECT category, COALESCE(SUM(amount), 0) AS total
                FROM transactions
                WHERE type = 'expense'
                GROUP BY category
                ORDER BY total DESC
                """
            ).fetchall()
            category_breakdown = {
                row["category"]: round(float(row["total"]), 2) for row in breakdown_rows
            }

            return (
                jsonify(
                    {
                        "monthly_budget": round(monthly_budget, 2),
                        "total_income": total_income,
                        "total_expense": total_expense,
                        "remaining_balance": remaining_balance,
                        "total_transactions": total_transactions,
                        "category_breakdown": category_breakdown,
                    }
                ),
                200,
            )
    except sqlite3.Error as exc:
        return jsonify({"error": f"Database error: {exc}"}), 500


@app.route("/api/budget", methods=["PUT"])
def update_budget():
    """Update the monthly budget in the settings table."""
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON payload."}), 400

    try:
        monthly_budget = float(data.get("monthly_budget"))
    except (TypeError, ValueError):
        return jsonify({"error": "Monthly budget must be a valid number."}), 400

    if not math.isfinite(monthly_budget) or monthly_budget <= 0:
        return jsonify({"error": "Monthly budget must be greater than 0."}), 400

    monthly_budget = round(monthly_budget, 2)

    try:
        with closing(get_connection()) as conn:
            with conn:
                conn.execute(
                    "UPDATE settings SET monthly_budget = ? WHERE id = 1",
                    (monthly_budget,),
                )
            return jsonify({"monthly_budget": monthly_budget}), 200
    except sqlite3.Error as exc:
        return jsonify({"error": f"Database error: {exc}"}), 500


@app.route("/api/export/csv", methods=["GET"])
def export_csv():
    """Stream all transactions as a downloadable CSV file."""
    try:
        with closing(get_connection()) as conn:
            rows = conn.execute(
                """
                SELECT id, date, title, category, type, amount, created_at
                FROM transactions
                ORDER BY date DESC, id DESC
                """
            ).fetchall()

        output = io.StringIO()
        writer = csv.writer(output)
        writer.writerow(["ID", "Date", "Title", "Category", "Type", "Amount", "Created At"])
        for row in rows:
            writer.writerow(
                [
                    row["id"],
                    row["date"],
                    row["title"],
                    row["category"],
                    row["type"],
                    f"{row['amount']:.2f}",
                    row["created_at"],
                ]
            )

        return Response(
            output.getvalue(),
            mimetype="text/csv",
            headers={
                "Content-Disposition": "attachment; filename=studytrack_expenses.csv"
            },
        )
    except sqlite3.Error as exc:
        return jsonify({"error": f"Database error: {exc}"}), 500


@app.errorhandler(404)
def handle_not_found(_err):
    """Return clean JSON for unknown API routes."""
    if request.path.startswith("/api/"):
        return jsonify({"error": "API endpoint not found."}), 404
    return jsonify({"error": "Resource not found."}), 404


@app.errorhandler(500)
def handle_server_error(_err):
    """Return clean JSON for unexpected server errors."""
    return jsonify({"error": "Internal server error."}), 500


if __name__ == "__main__":
    init_db()
    app.run(debug=os.environ.get("FLASK_DEBUG", "false").lower() == "true")
