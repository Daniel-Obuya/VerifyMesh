"""
Migration 016: Correct task lifecycle statuses (DRAFT, ACTIVE, IN_PROGRESS, CANCELLED)
and add assignment metadata (assigned_at, assigned_by) to task_applications.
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

    try:
        with conn.cursor() as cur:
            print("[RUN] Expanding tasks.status enum safely...")
            cur.execute("""
                ALTER TABLE `tasks`
                MODIFY COLUMN `status` enum('DRAFT','ACTIVE','INACTIVE','IN_PROGRESS','COMPLETED','CANCELLED')
                COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT'
            """)

            print("[RUN] Migrating legacy INACTIVE -> DRAFT and COMPLETED -> IN_PROGRESS...")
            cur.execute("UPDATE `tasks` SET `status` = 'DRAFT' WHERE `status` = 'INACTIVE'")
            cur.execute("UPDATE `tasks` SET `status` = 'IN_PROGRESS' WHERE `status` = 'COMPLETED'")

            print("[RUN] Narrowing tasks.status enum to ('DRAFT','ACTIVE','IN_PROGRESS','CANCELLED')...")
            cur.execute("""
                ALTER TABLE `tasks`
                MODIFY COLUMN `status` enum('DRAFT','ACTIVE','IN_PROGRESS','CANCELLED')
                COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT'
            """)

            for col_name, ddl in [
                ("assigned_at", "ALTER TABLE `task_applications` ADD COLUMN `assigned_at` datetime DEFAULT NULL AFTER `updated_at`"),
                ("assigned_by", "ALTER TABLE `task_applications` ADD COLUMN `assigned_by` int unsigned DEFAULT NULL AFTER `assigned_at`"),
            ]:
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
                if cur.fetchone()["cnt"] == 0:
                    print(f"[RUN] Adding {col_name} to task_applications...")
                    cur.execute(ddl)
                else:
                    print(f"[SKIP] {col_name} already exists on task_applications.")

            cur.execute("""
                INSERT INTO schema_migrations (migration_name, applied_at)
                VALUES ('016_task_lifecycle_and_staffing', NOW())
                ON DUPLICATE KEY UPDATE applied_at = NOW()
            """)
            conn.commit()
            print("[SUCCESS] Migration 016 applied successfully.")
    except Exception as e:
        conn.rollback()
        print(f"[ERROR] Migration failed: {e}")
        sys.exit(1)
    finally:
        conn.close()


if __name__ == "__main__":
    run_migration()
