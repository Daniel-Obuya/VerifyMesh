"""
Migration 024: Add `performance_rating` column and completed-history index to `task_assignments`,
and idempotently seed realistic historical `COMPLETED` tasks + verified performance ratings
for existing experienced agents without affecting any active tasks or assignment #1.
"""

import json
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))
from backend.db import get_mysql_connection


HISTORICAL_SEED_RECORDS = [
    {
        "agent_id": 1,
        "task_name": "Customer Success Associate",
        "employer_name": "VerifyMesh Partner Operations",
        "category_preference": "Customer Support",
        "description": (
            "Managed post-onboarding account check-ins, SLA ticket follow-ups, and retention "
            "reviews for mid-market employer teams."
        ),
        "expected_duration": "3 months",
        "fixed_budget": 60000,
        "assigned_at": "2026-07-20 09:00:00",
        "start_date": "2026-07-20",
        "end_date": "2026-10-18",
        "completed_at": "2026-10-18 14:30:00",
        "performance_rating": 4.6,
        "completion_notes": "Thoughtful and thorough across all client check-ins.",
    },
    {
        "agent_id": 1,
        "task_name": "Support Desk Agent",
        "employer_name": "VerifyMesh Service Desk",
        "category_preference": "Customer Support",
        "description": (
            "Handled inbound customer support queues, ticket triage, and structured escalation "
            "documentation across enterprise accounts."
        ),
        "expected_duration": "2 months",
        "fixed_budget": 45000,
        "assigned_at": "2026-05-18 09:00:00",
        "start_date": "2026-05-18",
        "end_date": "2026-07-22",
        "completed_at": "2026-07-22 16:00:00",
        "performance_rating": 4.5,
        "completion_notes": "Friendly, efficient, and consistently met SLA targets.",
    },
    {
        "agent_id": 5,
        "task_name": "Enterprise Support Onboarding Coordinator",
        "employer_name": "VerifyMesh Partner Operations",
        "category_preference": "Customer Support",
        "description": (
            "Coordinated workspace onboarding schedules, verified compliance handoff checklists, "
            "and trained partner operators on reporting workflows."
        ),
        "expected_duration": "2 months",
        "fixed_budget": 55000,
        "assigned_at": "2026-06-15 09:00:00",
        "start_date": "2026-06-15",
        "end_date": "2026-08-15",
        "completed_at": "2026-08-15 11:15:00",
        "performance_rating": 4.4,
        "completion_notes": "Clear communication and reliable onboarding documentation.",
    },
]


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
            if not _column_exists(cur, "task_assignments", "performance_rating"):
                print("[RUN] Adding `performance_rating` column to `task_assignments`...")
                cur.execute(
                    """
                    ALTER TABLE `task_assignments`
                    ADD COLUMN `performance_rating` decimal(2,1) DEFAULT NULL
                    AFTER `completion_notes`
                    """
                )
            else:
                print("[SKIP] Column `task_assignments.performance_rating` already exists.")

            if not _index_exists(cur, "task_assignments", "idx_ta_agent_completed"):
                print("[RUN] Adding `idx_ta_agent_completed` index to `task_assignments`...")
                cur.execute(
                    """
                    ALTER TABLE `task_assignments`
                    ADD KEY `idx_ta_agent_completed` (`agent_id`, `assignment_status`, `completed_at`)
                    """
                )
            else:
                print("[SKIP] Index `idx_ta_agent_completed` already exists.")

            # Resolve Workforce Officer & Categories
            cur.execute(
                """
                SELECT user_id, full_name, email
                FROM users
                WHERE role IN ('WORKFORCE_OFFICER', 'Workforce Officer', 'ADMIN', 'Administrator')
                  AND is_active = 1
                ORDER BY user_id ASC
                LIMIT 1
                """
            )
            officer = cur.fetchone()
            officer_id = officer["user_id"] if officer else 1
            officer_name = officer["full_name"] if officer else "Workforce Officer"
            officer_email = officer["email"] if officer else "workforce@verifymesh.io"

            cur.execute("SELECT category_id, category_name FROM categories ORDER BY category_id ASC")
            cat_rows = cur.fetchall()
            cats_by_name = {str(r["category_name"]).lower(): r for r in cat_rows}
            default_cat = cat_rows[0] if cat_rows else {"category_id": 1, "category_name": "Customer Support"}

            seeded_count = 0
            for item in HISTORICAL_SEED_RECORDS:
                agent_id = item["agent_id"]
                cur.execute(
                    "SELECT agent_id, experience_months FROM agents WHERE agent_id = %s LIMIT 1",
                    (agent_id,),
                )
                agent_row = cur.fetchone()
                if not agent_row:
                    print(f"[SKIP] Agent #{agent_id} not found; skipping '{item['task_name']}'.")
                    continue

                cur.execute(
                    """
                    SELECT tas.assignment_id
                    FROM task_assignments tas
                    JOIN tasks t ON tas.task_id = t.task_id
                    WHERE tas.agent_id = %s
                      AND t.task_name = %s
                      AND tas.assignment_status = 'COMPLETED'
                    LIMIT 1
                    """,
                    (agent_id, item["task_name"]),
                )
                if cur.fetchone():
                    continue

                cat = cats_by_name.get(item["category_preference"].lower(), default_cat)
                cat_id = cat["category_id"]
                cat_name = cat["category_name"]

                cur.execute(
                    """
                    INSERT INTO tasks (
                        category_id, task_name, employer_name, description, status,
                        work_arrangement, payment_type, currency, fixed_budget,
                        compensation_amount, payment_frequency, positions_count,
                        expected_duration, start_date, created_at, updated_at
                    ) VALUES (
                        %s, %s, %s, %s, 'IN_PROGRESS',
                        'Remote', 'Fixed Budget', 'KES', %s,
                        %s, 'Upon Completion', 1,
                        %s, %s, %s, %s
                    )
                    """,
                    (
                        cat_id,
                        item["task_name"],
                        item["employer_name"],
                        item["description"],
                        item["fixed_budget"],
                        item["fixed_budget"],
                        item["expected_duration"],
                        item["start_date"],
                        item["assigned_at"],
                        item["completed_at"],
                    ),
                )
                hist_task_id = cur.lastrowid

                cur.execute(
                    """
                    INSERT INTO task_requirements (
                        task_id, minimum_competency, minimum_experience_months, exam_required
                    ) VALUES (%s, 'ELIGIBLE', 6, 0)
                    """,
                    (hist_task_id,),
                )

                cur.execute(
                    """
                    INSERT INTO task_applications (
                        agent_id, task_id, status, applied_at, updated_at, assigned_at, assigned_by, notes
                    ) VALUES (
                        %s, %s, 'Assigned', %s, %s, %s, %s, %s
                    )
                    """,
                    (
                        agent_id,
                        hist_task_id,
                        item["assigned_at"],
                        item["completed_at"],
                        item["assigned_at"],
                        officer_id,
                        "Historical completed VerifyMesh engagement.",
                    ),
                )
                hist_app_id = cur.lastrowid

                task_snapshot = {
                    "task_id": hist_task_id,
                    "task_name": item["task_name"],
                    "title": item["task_name"],
                    "employer_name": item["employer_name"],
                    "category": cat_name,
                    "category_name": cat_name,
                    "description": item["description"],
                    "work_arrangement": "Remote",
                    "payment_type": "Fixed Budget",
                    "currency": "KES",
                    "fixed_budget": float(item["fixed_budget"]),
                    "payout": f"KES {int(item['fixed_budget']):,}",
                    "expected_duration": item["expected_duration"],
                    "start_date": item["start_date"],
                }
                elig_snapshot = {
                    "evaluated_at": item["assigned_at"],
                    "agent_experience_months": int(agent_row.get("experience_months") or 0),
                    "minimum_experience_months": 6,
                    "all_mandatory_requirements_verified": True,
                }

                cur.execute(
                    """
                    INSERT INTO task_assignments (
                        application_id, task_id, agent_id, assigned_by,
                        assignment_status, assigned_at, start_date, end_date,
                        contact_name, contact_email,
                        completed_at, completed_by, completion_notes, performance_rating,
                        original_task_snapshot_json, eligibility_snapshot_json
                    ) VALUES (
                        %s, %s, %s, %s,
                        'COMPLETED', %s, %s, %s,
                        %s, %s,
                        %s, %s, %s, %s,
                        %s, %s
                    )
                    """,
                    (
                        hist_app_id,
                        hist_task_id,
                        agent_id,
                        officer_id,
                        item["assigned_at"],
                        item["start_date"],
                        item["end_date"],
                        officer_name,
                        officer_email,
                        item["completed_at"],
                        officer_id,
                        item["completion_notes"],
                        item["performance_rating"],
                        json.dumps(task_snapshot),
                        json.dumps(elig_snapshot),
                    ),
                )
                seeded_count += 1
                print(
                    f"[SEED] Created completed assignment '{item['task_name']}' "
                    f"(rating={item['performance_rating']}) for agent_id={agent_id}."
                )

            cur.execute(
                """
                INSERT INTO schema_migrations (migration_name, applied_at)
                VALUES ('024_assignment_ratings.sql', NOW())
                ON DUPLICATE KEY UPDATE applied_at = NOW()
                """
            )
            conn.commit()
            print(f"[OK] Migration 024 completed. Seeded {seeded_count} completed task(s).")
    except Exception as exc:
        conn.rollback()
        print(f"[FAIL] Migration 024 failed: {exc}")
        raise
    finally:
        conn.close()


if __name__ == "__main__":
    run_migration()
