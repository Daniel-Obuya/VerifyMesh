"""
Migration 021: Non-destructively extend `tasks` and `task_assessment_topics`
to store structured task specifications, extended work arrangement & compensation
metadata, and per-task topic passing thresholds while preserving all existing tasks.
"""

import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))
from backend.db import get_mysql_connection


def _column_exists(cur, table_name, column_name):
    cur.execute(
        """
        SELECT COUNT(*) AS cnt
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = %s
          AND COLUMN_NAME = %s
        """,
        (table_name, column_name),
    )
    return cur.fetchone()["cnt"] > 0


def _get_column_type(cur, table_name, column_name):
    cur.execute(
        """
        SELECT COLUMN_TYPE
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = %s
          AND COLUMN_NAME = %s
        """,
        (table_name, column_name),
    )
    row = cur.fetchone()
    return str(row["COLUMN_TYPE"]) if row else ""


def run_migration():
    conn = get_mysql_connection()
    if not conn:
        print("[FAIL] Cannot connect to MySQL.")
        sys.exit(1)

    try:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) AS cnt FROM tasks")
            tasks_before = int(cur.fetchone()["cnt"])
            print(f"[INFO] Existing tasks before migration: {tasks_before}")

            task_columns = [
                ("employer_name", "VARCHAR(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `task_name`"),
                ("role_purpose", "TEXT COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `description`"),
                ("intended_outcome", "TEXT COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `role_purpose`"),
                ("target_stakeholders", "VARCHAR(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `intended_outcome`"),
                ("responsibilities_json", "JSON DEFAULT NULL AFTER `target_stakeholders`"),
                ("deliverables_json", "JSON DEFAULT NULL AFTER `deliverables`"),
                ("skills_specification_json", "JSON DEFAULT NULL AFTER `required_skills`"),
                ("tools_resources_json", "JSON DEFAULT NULL AFTER `skills_specification_json`"),
                ("working_hours", "VARCHAR(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `location`"),
                ("start_date", "DATE DEFAULT NULL AFTER `expected_duration`"),
                ("work_conditions", "TEXT COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `start_date`"),
                ("compensation_amount", "DECIMAL(10,2) DEFAULT NULL AFTER `fixed_budget`"),
                ("payment_terms", "VARCHAR(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `compensation_amount`"),
                ("payment_frequency", "VARCHAR(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `payment_terms`"),
            ]

            for col_name, col_def in task_columns:
                if not _column_exists(cur, "tasks", col_name):
                    print(f"[RUN] Adding tasks.{col_name}...")
                    cur.execute(f"ALTER TABLE `tasks` ADD COLUMN `{col_name}` {col_def}")
                else:
                    print(f"[SKIP] tasks.{col_name} already exists.")

            pay_type_col = _get_column_type(cur, "tasks", "payment_type")
            if "Daily" not in pay_type_col or "Task-Based" not in pay_type_col:
                print("[RUN] Expanding tasks.payment_type ENUM to include Daily and Task-Based...")
                cur.execute(
                    "ALTER TABLE `tasks` "
                    "MODIFY COLUMN `payment_type` ENUM('Hourly','Fixed Budget','Daily','Task-Based') "
                    "COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'Fixed Budget'"
                )
            else:
                print("[SKIP] tasks.payment_type ENUM already supports Daily and Task-Based.")

            if not _column_exists(cur, "task_assessment_topics", "passing_score"):
                print("[RUN] Adding task_assessment_topics.passing_score...")
                cur.execute(
                    "ALTER TABLE `task_assessment_topics` "
                    "ADD COLUMN `passing_score` DECIMAL(5,2) DEFAULT NULL AFTER `is_mandatory`"
                )
            else:
                print("[SKIP] task_assessment_topics.passing_score already exists.")

            cur.execute("SELECT COUNT(*) AS cnt FROM tasks")
            tasks_after = int(cur.fetchone()["cnt"])
            if tasks_after < tasks_before:
                raise RuntimeError(f"Safety check failed: task count dropped ({tasks_before} -> {tasks_after})")

            cur.execute(
                """
                INSERT INTO schema_migrations (migration_name, applied_at)
                VALUES ('021_task_specification_enhancements.sql', NOW())
                ON DUPLICATE KEY UPDATE applied_at = NOW()
                """
            )
            conn.commit()
            print(f"[OK] Migration 021 completed successfully. Preserved {tasks_after} existing task(s).")
    except Exception as exc:
        conn.rollback()
        print(f"[FAIL] Migration 021 failed: {exc}")
        raise
    finally:
        conn.close()


if __name__ == "__main__":
    run_migration()
