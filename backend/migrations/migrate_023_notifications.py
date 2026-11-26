"""
Migration 023: Introduce `notifications` table for persistent Stage 5 notifications
and idempotently backfill active `ASSIGNED` task assignments.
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
            if not _table_exists(cur, "notifications"):
                print("[RUN] Creating table `notifications`...")
                sql_path = os.path.join(os.path.dirname(__file__), "023_notifications.sql")
                with open(sql_path, "r", encoding="utf-8") as fh:
                    ddl = fh.read()
                cur.execute(ddl)
            else:
                print("[SKIP] Table `notifications` already exists.")

            cur.execute(
                """
                SELECT
                    tas.assignment_id,
                    tas.application_id,
                    tas.task_id,
                    tas.assigned_at,
                    a.user_id,
                    t.task_name
                FROM task_assignments tas
                JOIN agents a ON tas.agent_id = a.agent_id
                JOIN tasks t ON tas.task_id = t.task_id
                WHERE tas.assignment_status = 'ASSIGNED'
                  AND NOT EXISTS (
                      SELECT 1
                      FROM notifications n
                      WHERE n.user_id = a.user_id
                        AND n.related_assignment_id = tas.assignment_id
                        AND n.notification_type = 'TASK_ASSIGNED'
                  )
                ORDER BY tas.assignment_id ASC
                """
            )
            rows_to_backfill = cur.fetchall()
            backfilled_count = 0

            for row in rows_to_backfill:
                assignment_id = row["assignment_id"]
                task_name = row["task_name"]
                title = f"Task Assigned: {task_name}"
                message = (
                    f"You have been formally assigned to '{task_name}'. "
                    "Review deliverables, schedule, and assignment instructions before starting."
                )
                action_url = f"/assignments/{assignment_id}"
                cur.execute(
                    """
                    INSERT INTO notifications (
                        user_id, notification_type, title, message, action_url,
                        related_task_id, related_application_id, related_assignment_id,
                        is_read, created_at
                    ) VALUES (
                        %s, 'TASK_ASSIGNED', %s, %s, %s,
                        %s, %s, %s,
                        0, COALESCE(%s, NOW())
                    )
                    """,
                    (
                        row["user_id"],
                        title,
                        message,
                        action_url,
                        row["task_id"],
                        row["application_id"],
                        assignment_id,
                        row.get("assigned_at"),
                    ),
                )
                backfilled_count += 1
                print(
                    f"[BACKFILL] Created TASK_ASSIGNED notification for assignment_id={assignment_id} "
                    f"(user_id={row['user_id']}, task_id={row['task_id']})."
                )

            cur.execute(
                """
                INSERT INTO schema_migrations (migration_name, applied_at)
                VALUES ('023_notifications.sql', NOW())
                ON DUPLICATE KEY UPDATE applied_at = NOW()
                """
            )
            conn.commit()
            print(f"[OK] Migration 023 completed. Backfilled {backfilled_count} notification(s).")
    except Exception as exc:
        conn.rollback()
        print(f"[FAIL] Migration 023 failed: {exc}")
        raise
    finally:
        conn.close()


if __name__ == "__main__":
    run_migration()
