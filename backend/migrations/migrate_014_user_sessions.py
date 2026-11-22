"""
Migration 014: Create user_sessions table for server-side session lifecycle & role-based inactivity timeouts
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
            print("[RUN] Creating user_sessions table if not exists...")
            cur.execute("""
                CREATE TABLE IF NOT EXISTS `user_sessions` (
                  `session_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
                  `user_id` int unsigned NOT NULL,
                  `role` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
                  `device_info` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
                  `ip_address` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
                  `created_at` datetime NOT NULL,
                  `last_activity_at` datetime NOT NULL,
                  `inactivity_expires_at` datetime NOT NULL,
                  `absolute_expires_at` datetime NOT NULL,
                  `revoked_at` datetime DEFAULT NULL,
                  `revoked_by` int unsigned DEFAULT NULL,
                  `revoke_reason` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
                  `status` enum('ACTIVE','EXPIRED','REVOKED') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',
                  PRIMARY KEY (`session_id`),
                  KEY `idx_user_sessions_user_status` (`user_id`, `status`),
                  KEY `idx_user_sessions_status_inactivity` (`status`, `inactivity_expires_at`),
                  KEY `idx_user_sessions_status_absolute` (`status`, `absolute_expires_at`),
                  CONSTRAINT `fk_user_sessions_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            """)
            cur.execute("""
                INSERT INTO schema_migrations (migration_name, applied_at)
                VALUES ('014_user_sessions', NOW())
                ON DUPLICATE KEY UPDATE applied_at = NOW()
            """)
            conn.commit()
            print("[SUCCESS] Migration 014 applied successfully.")
    except Exception as e:
        conn.rollback()
        print(f"[ERROR] Migration failed: {e}")
        sys.exit(1)
    finally:
        conn.close()


if __name__ == "__main__":
    run_migration()
