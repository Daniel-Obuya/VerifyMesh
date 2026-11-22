"""
Migration 013: Add optional Post-Shortlist Live Verification columns to task_applications
"""

import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '../..')))
from backend.db import get_mysql_connection


def run_migration():
    conn = get_mysql_connection()
    if not conn:
        print("[FAIL] Cannot connect to MySQL.")
        sys.exit(1)

    columns_to_add = [
        (
            "live_check_status",
            "ALTER TABLE `task_applications` ADD COLUMN `live_check_status` ENUM('NOT_REQUESTED', 'SCHEDULED', 'PASSED', 'FAILED') NOT NULL DEFAULT 'NOT_REQUESTED' AFTER `notes`",
        ),
        (
            "live_check_scheduled_at",
            "ALTER TABLE `task_applications` ADD COLUMN `live_check_scheduled_at` DATETIME NULL AFTER `live_check_status`",
        ),
        (
            "live_check_meeting_url",
            "ALTER TABLE `task_applications` ADD COLUMN `live_check_meeting_url` VARCHAR(512) NULL AFTER `live_check_scheduled_at`",
        ),
        (
            "live_check_notes",
            "ALTER TABLE `task_applications` ADD COLUMN `live_check_notes` TEXT NULL AFTER `live_check_meeting_url`",
        ),
        (
            "live_check_verified_by",
            "ALTER TABLE `task_applications` ADD COLUMN `live_check_verified_by` INT UNSIGNED NULL AFTER `live_check_notes`",
        ),
        (
            "live_check_completed_at",
            "ALTER TABLE `task_applications` ADD COLUMN `live_check_completed_at` DATETIME NULL AFTER `live_check_verified_by`",
        ),
    ]

    try:
        with conn.cursor() as cur:
            for col_name, ddl in columns_to_add:
                cur.execute(
                    """
                    SELECT COUNT(*) AS cnt
                    FROM information_schema.COLUMNS
                    WHERE TABLE_SCHEMA = DATABASE()
                      AND TABLE_NAME = 'task_applications'
                      AND COLUMN_NAME = %s
                    """,
                    (col_name,),
                )
                exists = cur.fetchone()["cnt"] > 0
                if not exists:
                    print(f"[RUN] Adding column {col_name} to task_applications...")
                    cur.execute(ddl)
                else:
                    print(f"[SKIP] Column {col_name} already exists on task_applications.")

            cur.execute(
                """
                INSERT INTO schema_migrations (migration_name, applied_at)
                VALUES ('013_live_verification_checks', NOW())
                ON DUPLICATE KEY UPDATE applied_at = NOW()
                """
            )
            conn.commit()
            print("[SUCCESS] Migration 013 applied successfully.")
    except Exception as e:
        conn.rollback()
        print(f"[ERROR] Migration failed: {e}")
        sys.exit(1)
    finally:
        conn.close()


if __name__ == "__main__":
    run_migration()
