"""
Migration 020: Create the stage2_inference_logs table for real-time Stage 2
Logistic Regression v3 advisory inference telemetry in Platform Admin ML Governance.
"""

import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))
from backend.db import get_mysql_connection


def _table_exists(cur, table_name):
    cur.execute(
        """
        SELECT COUNT(*) AS cnt
        FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = %s
        """,
        (table_name,),
    )
    return cur.fetchone()["cnt"] > 0


def run_migration():
    conn = get_mysql_connection()
    if not conn:
        print("[FAIL] Cannot connect to MySQL.")
        sys.exit(1)

    try:
        with conn.cursor() as cur:
            if not _table_exists(cur, "stage2_inference_logs"):
                print("[RUN] Creating stage2_inference_logs table...")
                cur.execute(
                    """
                    CREATE TABLE IF NOT EXISTS `stage2_inference_logs` (
                      `inference_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                      `application_id` INT DEFAULT NULL,
                      `task_id` INT NOT NULL,
                      `agent_id` INT NOT NULL,
                      `model_name` VARCHAR(120) NOT NULL,
                      `model_version` VARCHAR(32) NOT NULL,
                      `model_sha256` CHAR(64) DEFAULT NULL,
                      `suitability_score` DECIMAL(6,4) NOT NULL,
                      `suitability_percent` DECIMAL(5,2) NOT NULL,
                      `predicted_class` TINYINT(1) NOT NULL,
                      `advisory_tier` VARCHAR(64) NOT NULL,
                      `advisory_tier_code` VARCHAR(32) NOT NULL,
                      `applied_threshold` DECIMAL(4,2) NOT NULL DEFAULT 0.60,
                      `feature_snapshot_json` JSON DEFAULT NULL,
                      `evaluated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                      PRIMARY KEY (`inference_id`),
                      KEY `idx_stage2_inf_app_model` (`application_id`, `model_version`, `evaluated_at`),
                      KEY `idx_stage2_inf_task_agent` (`task_id`, `agent_id`),
                      KEY `idx_stage2_inf_tier` (`advisory_tier_code`, `evaluated_at`),
                      KEY `idx_stage2_inf_eval_at` (`evaluated_at`)
                    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
                    """
                )
            else:
                print("[SKIP] stage2_inference_logs already exists.")

            cur.execute(
                """
                INSERT INTO schema_migrations (migration_name, applied_at)
                VALUES ('020_stage2_inference_logs.sql', NOW())
                ON DUPLICATE KEY UPDATE applied_at = NOW()
                """
            )
            conn.commit()
            print("[OK] Migration 020 completed successfully.")
    except Exception as exc:
        conn.rollback()
        print(f"[FAIL] Migration 020 failed: {exc}")
        raise
    finally:
        conn.close()


if __name__ == "__main__":
    run_migration()
