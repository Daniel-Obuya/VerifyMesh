"""
Migration 018: Create assessment_retake_requests table for in-app agent retake appeals
and Workforce Officer review/approval workflow.
"""

import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))
from backend.db import get_mysql_connection


def run_migration():
    conn = get_mysql_connection()
    if not conn:
        print("[FAIL] Cannot connect to MySQL.")
        sys.exit(1)

    try:
        with conn.cursor() as cur:
            print("[RUN] Creating assessment_retake_requests table...")
            cur.execute("""
                CREATE TABLE IF NOT EXISTS `assessment_retake_requests` (
                    `request_id` int unsigned NOT NULL AUTO_INCREMENT,
                    `agent_id` int unsigned NOT NULL,
                    `topic_id` int unsigned NOT NULL,
                    `reason` text COLLATE utf8mb4_unicode_ci NOT NULL,
                    `status` enum('PENDING','APPROVED','DENIED') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
                    `reviewed_by` int unsigned DEFAULT NULL,
                    `review_notes` text COLLATE utf8mb4_unicode_ci,
                    `reviewed_at` datetime DEFAULT NULL,
                    `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    PRIMARY KEY (`request_id`),
                    KEY `idx_retake_agent_topic_status` (`agent_id`, `topic_id`, `status`),
                    KEY `idx_retake_status_created` (`status`, `created_at`),
                    CONSTRAINT `fk_retake_agent` FOREIGN KEY (`agent_id`) REFERENCES `agents` (`agent_id`) ON DELETE CASCADE ON UPDATE CASCADE,
                    CONSTRAINT `fk_retake_topic` FOREIGN KEY (`topic_id`) REFERENCES `assessment_topics` (`topic_id`) ON DELETE CASCADE ON UPDATE CASCADE,
                    CONSTRAINT `fk_retake_reviewer` FOREIGN KEY (`reviewed_by`) REFERENCES `users` (`user_id`) ON DELETE SET NULL ON UPDATE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            """)
            cur.execute("""
                INSERT INTO schema_migrations (migration_name, applied_at)
                VALUES ('018_assessment_retake_requests.sql', NOW())
                ON DUPLICATE KEY UPDATE applied_at = NOW()
            """)
            conn.commit()
            print("[OK] Migration 018 completed successfully.")
    except Exception as exc:
        conn.rollback()
        print(f"[FAIL] Migration 018 failed: {exc}")
        raise
    finally:
        conn.close()


if __name__ == "__main__":
    run_migration()
