"""
Migration 017: Certificate Document Uploads & Skills/Categories Integration.
Adds document metadata columns to agent_certifications, active/timestamp metadata
to skills, proficiency/evidence tracking to agent_skills, task_skills join table,
and seeds initial standardised skills mapped to existing categories when empty.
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


def _index_exists(cur, table_name, index_name):
    cur.execute(
        """
        SELECT COUNT(*) AS cnt
        FROM information_schema.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = %s
          AND INDEX_NAME = %s
        """,
        (table_name, index_name),
    )
    return cur.fetchone()["cnt"] > 0


def _fk_exists(cur, table_name, constraint_name):
    cur.execute(
        """
        SELECT COUNT(*) AS cnt
        FROM information_schema.TABLE_CONSTRAINTS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = %s
          AND CONSTRAINT_NAME = %s
          AND CONSTRAINT_TYPE = 'FOREIGN KEY'
        """,
        (table_name, constraint_name),
    )
    return cur.fetchone()["cnt"] > 0


def run_migration():
    conn = get_mysql_connection()
    if not conn:
        print("[FAIL] Cannot connect to MySQL.")
        sys.exit(1)

    try:
        with conn.cursor() as cur:
            # 1. agent_certifications document metadata
            cert_cols = [
                ("document_original_name", "ALTER TABLE `agent_certifications` ADD COLUMN `document_original_name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `credential_url`"),
                ("document_storage_key", "ALTER TABLE `agent_certifications` ADD COLUMN `document_storage_key` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `document_original_name`"),
                ("document_mime_type", "ALTER TABLE `agent_certifications` ADD COLUMN `document_mime_type` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `document_storage_key`"),
                ("document_size_bytes", "ALTER TABLE `agent_certifications` ADD COLUMN `document_size_bytes` int unsigned DEFAULT NULL AFTER `document_mime_type`"),
                ("document_uploaded_at", "ALTER TABLE `agent_certifications` ADD COLUMN `document_uploaded_at` datetime DEFAULT NULL AFTER `document_size_bytes`"),
                ("document_uploaded_by", "ALTER TABLE `agent_certifications` ADD COLUMN `document_uploaded_by` int unsigned DEFAULT NULL AFTER `document_uploaded_at`"),
            ]
            for col_name, ddl in cert_cols:
                if not _column_exists(cur, "agent_certifications", col_name):
                    print(f"[RUN] Adding {col_name} to agent_certifications...")
                    cur.execute(ddl)
                else:
                    print(f"[SKIP] {col_name} already exists on agent_certifications.")

            if not _index_exists(cur, "agent_certifications", "idx_agent_certifications_doc_key"):
                cur.execute("ALTER TABLE `agent_certifications` ADD INDEX `idx_agent_certifications_doc_key` (`document_storage_key`)")
            if not _fk_exists(cur, "agent_certifications", "fk_agent_certifications_doc_uploader"):
                cur.execute(
                    "ALTER TABLE `agent_certifications` ADD CONSTRAINT `fk_agent_certifications_doc_uploader` "
                    "FOREIGN KEY (`document_uploaded_by`) REFERENCES `users` (`user_id`) ON DELETE SET NULL ON UPDATE CASCADE"
                )

            # 2. skills catalogue enhancements
            skill_cols = [
                ("is_active", "ALTER TABLE `skills` ADD COLUMN `is_active` tinyint(1) NOT NULL DEFAULT 1 AFTER `description`"),
                ("created_at", "ALTER TABLE `skills` ADD COLUMN `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER `is_active`"),
                ("updated_at", "ALTER TABLE `skills` ADD COLUMN `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER `created_at`"),
            ]
            for col_name, ddl in skill_cols:
                if not _column_exists(cur, "skills", col_name):
                    print(f"[RUN] Adding {col_name} to skills...")
                    cur.execute(ddl)

            # 3. agent_skills enhancements
            cur.execute("ALTER TABLE `agent_skills` MODIFY COLUMN `skill_score` decimal(5,2) NOT NULL DEFAULT 0.00")
            agent_skill_cols = [
                ("proficiency_level", "ALTER TABLE `agent_skills` ADD COLUMN `proficiency_level` enum('BEGINNER','INTERMEDIATE','ADVANCED','EXPERT') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'INTERMEDIATE' AFTER `skill_score`"),
                ("evidence_status", "ALTER TABLE `agent_skills` ADD COLUMN `evidence_status` enum('SELF_DECLARED','EVIDENCE_SUPPORTED','ASSESSMENT_VERIFIED') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'SELF_DECLARED' AFTER `proficiency_level`"),
                ("notes", "ALTER TABLE `agent_skills` ADD COLUMN `notes` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `evidence_status`"),
                ("created_at", "ALTER TABLE `agent_skills` ADD COLUMN `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER `notes`"),
                ("updated_at", "ALTER TABLE `agent_skills` ADD COLUMN `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER `created_at`"),
            ]
            for col_name, ddl in agent_skill_cols:
                if not _column_exists(cur, "agent_skills", col_name):
                    print(f"[RUN] Adding {col_name} to agent_skills...")
                    cur.execute(ddl)

            # 4. task_skills join table
            cur.execute("""
                CREATE TABLE IF NOT EXISTS `task_skills` (
                    `task_id` int unsigned NOT NULL,
                    `skill_id` int unsigned NOT NULL,
                    `is_mandatory` tinyint(1) NOT NULL DEFAULT 0,
                    `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (`task_id`, `skill_id`),
                    KEY `idx_task_skills_skill` (`skill_id`),
                    CONSTRAINT `fk_task_skills_task` FOREIGN KEY (`task_id`) REFERENCES `tasks` (`task_id`) ON DELETE CASCADE ON UPDATE CASCADE,
                    CONSTRAINT `fk_task_skills_skill` FOREIGN KEY (`skill_id`) REFERENCES `skills` (`skill_id`) ON DELETE RESTRICT ON UPDATE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            """)

            # 5. Seed initial skills catalogue from existing categories if empty
            cur.execute("SELECT COUNT(*) AS cnt FROM `skills`")
            if cur.fetchone()["cnt"] == 0:
                cur.execute("SELECT category_id, category_name FROM `categories`")
                cat_map = {r["category_name"].strip().lower(): r["category_id"] for r in cur.fetchall()}
                sales_id = cat_map.get("sales")
                support_id = cat_map.get("customer support")

                seed_rows = []
                if support_id:
                    seed_rows.extend([
                        (support_id, "Customer Communication", "Clear, empathetic written and verbal communication with customers."),
                        (support_id, "Conflict Resolution", "De-escalating customer complaints and resolving disputes professionally."),
                        (support_id, "Ticket Management", "Triaging, tracking, and resolving support tickets within SLA."),
                        (support_id, "CRM Management", "Maintaining accurate customer records and interaction logs in CRM tools."),
                        (support_id, "SLA Adherence", "Consistently meeting response and resolution time targets."),
                        (support_id, "Technical Troubleshooting", "Diagnosing and resolving product or technical issues step by step."),
                        (support_id, "Data Accuracy", "Recording customer and operational data accurately without errors."),
                    ])
                if sales_id:
                    seed_rows.extend([
                        (sales_id, "Consultative Selling", "Understanding client needs and recommending tailored solutions."),
                        (sales_id, "Lead Qualification", "Evaluating prospect fit, budget, and readiness to buy."),
                        (sales_id, "Product Knowledge", "Explaining product features, pricing, and value propositions accurately."),
                        (sales_id, "Objection Handling", "Addressing customer concerns constructively to move deals forward."),
                        (sales_id, "Account Management", "Building long-term client relationships and driving retention."),
                    ])

                if seed_rows:
                    print(f"[RUN] Seeding {len(seed_rows)} initial skills into skills catalogue...")
                    cur.executemany(
                        "INSERT IGNORE INTO `skills` (category_id, skill_name, description, is_active) VALUES (%s, %s, %s, 1)",
                        seed_rows,
                    )

            cur.execute(
                """
                INSERT INTO schema_migrations (migration_name, applied_at)
                VALUES ('017_certificate_documents_and_skills_integration.sql', NOW())
                ON DUPLICATE KEY UPDATE applied_at = NOW()
                """
            )
            conn.commit()
            print("[OK] Migration 017 completed successfully.")
    except Exception as exc:
        conn.rollback()
        print(f"[FAIL] Migration 017 failed: {exc}")
        raise
    finally:
        conn.close()


if __name__ == "__main__":
    run_migration()
