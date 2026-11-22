"""
Migration 015: Add auth_provider (LOCAL, GOOGLE, BOTH) to users and allow NULL password_hash for Google-only accounts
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
            print("[RUN] Allowing NULL password_hash on users for Google-only accounts...")
            cur.execute("""
                ALTER TABLE `users`
                MODIFY COLUMN `password_hash` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL
            """)

            cur.execute("""
                SELECT COUNT(*) AS cnt
                FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = DATABASE()
                  AND TABLE_NAME = 'users'
                  AND COLUMN_NAME = 'auth_provider'
            """)
            if cur.fetchone()["cnt"] == 0:
                print("[RUN] Adding auth_provider column to users...")
                cur.execute("""
                    ALTER TABLE `users`
                    ADD COLUMN `auth_provider` enum('LOCAL','GOOGLE','BOTH') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'LOCAL'
                    AFTER `password_hash`
                """)
            else:
                print("[SKIP] auth_provider column already exists on users.")

            cur.execute("""
                INSERT INTO schema_migrations (migration_name, applied_at)
                VALUES ('015_auth_provider_and_password_reset', NOW())
                ON DUPLICATE KEY UPDATE applied_at = NOW()
            """)
            conn.commit()
            print("[SUCCESS] Migration 015 applied successfully.")
    except Exception as e:
        conn.rollback()
        print(f"[ERROR] Migration failed: {e}")
        sys.exit(1)
    finally:
        conn.close()


if __name__ == "__main__":
    run_migration()
