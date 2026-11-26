"""
Migration 019: Add document_sha256 fingerprint column and index to agent_certifications,
and backfill SHA-256 digests for any existing uploaded certificate files on disk.
"""

import hashlib
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))
from backend.db import get_mysql_connection
from backend.file_security import resolve_certificate_file_path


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


def run_migration():
    conn = get_mysql_connection()
    if not conn:
        print("[FAIL] Cannot connect to MySQL.")
        sys.exit(1)

    try:
        with conn.cursor() as cur:
            if not _column_exists(cur, "agent_certifications", "document_sha256"):
                print("[RUN] Adding document_sha256 to agent_certifications...")
                cur.execute(
                    "ALTER TABLE `agent_certifications` "
                    "ADD COLUMN `document_sha256` char(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `document_size_bytes`"
                )
            else:
                print("[SKIP] document_sha256 already exists on agent_certifications.")

            if not _index_exists(cur, "agent_certifications", "idx_agent_certifications_doc_sha256"):
                print("[RUN] Adding idx_agent_certifications_doc_sha256 index...")
                cur.execute(
                    "ALTER TABLE `agent_certifications` "
                    "ADD INDEX `idx_agent_certifications_doc_sha256` (`document_sha256`)"
                )
            else:
                print("[SKIP] idx_agent_certifications_doc_sha256 already exists.")

            cur.execute(
                """
                SELECT agent_certification_id, document_storage_key
                FROM agent_certifications
                WHERE document_storage_key IS NOT NULL AND document_sha256 IS NULL
                """
            )
            backfilled = 0
            for row in cur.fetchall():
                fpath = resolve_certificate_file_path(row["document_storage_key"])
                if fpath:
                    digest = hashlib.sha256(fpath.read_bytes()).hexdigest()
                    cur.execute(
                        "UPDATE agent_certifications SET document_sha256 = %s WHERE agent_certification_id = %s",
                        (digest, row["agent_certification_id"]),
                    )
                    backfilled += 1
            print(f"[INFO] Backfilled SHA-256 digests for {backfilled} existing certificate document(s).")

            cur.execute(
                """
                INSERT INTO schema_migrations (migration_name, applied_at)
                VALUES ('019_certificate_document_sha256.sql', NOW())
                ON DUPLICATE KEY UPDATE applied_at = NOW()
                """
            )
            conn.commit()
            print("[OK] Migration 019 completed successfully.")
    except Exception as exc:
        conn.rollback()
        print(f"[FAIL] Migration 019 failed: {exc}")
        raise
    finally:
        conn.close()


if __name__ == "__main__":
    run_migration()
