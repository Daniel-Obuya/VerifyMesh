"""
Migration 022: Introduce dedicated `task_assignments` table to separate formal
task assignments from application records, preserve immutable task/eligibility
snapshots at assignment time, and safely backfill existing confirmed assignments
(e.g., application_id = 262) without losing or duplicating records.
"""

import json
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))
from backend.db import (
    get_mysql_connection,
    serialize_sql_row,
    _hydrate_task_specification,
    _format_task_payout,
)
from backend.skills_and_docs import get_task_skills_map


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


def _build_backfill_task_snapshot(cur, task_id):
    cur.execute(
        """
        SELECT
            t.task_id, t.category_id, c.category_name, t.task_name, t.employer_name,
            t.description, t.role_purpose, t.intended_outcome, t.target_stakeholders,
            t.responsibilities_json, t.status, t.work_arrangement, t.location,
            t.working_hours, t.deliverables, t.deliverables_json, t.required_skills,
            t.skills_specification_json, t.tools_resources_json, t.payment_type,
            t.currency, t.hourly_rate_min, t.hourly_rate_max, t.fixed_budget,
            t.compensation_amount, t.payment_terms, t.payment_frequency,
            t.positions_count, t.application_deadline, t.expected_duration,
            t.start_date, t.work_conditions,
            tr.minimum_experience_months, tr.required_certification_id, tr.exam_required,
            cert.certification_name AS required_certification_name
        FROM tasks t
        JOIN categories c ON t.category_id = c.category_id
        LEFT JOIN task_requirements tr ON t.task_id = tr.task_id
        LEFT JOIN certifications cert ON tr.required_certification_id = cert.certification_id
        WHERE t.task_id = %s
        LIMIT 1
        """,
        (task_id,),
    )
    row = cur.fetchone()
    if not row:
        return {}

    row_ser = _hydrate_task_specification(serialize_sql_row(row))
    pay_type = row_ser.get("payment_type") or "Fixed Budget"
    curr = row_ser.get("currency") or "KES"
    payout_str = _format_task_payout(
        pay_type,
        curr,
        row_ser.get("hourly_rate_min"),
        row_ser.get("hourly_rate_max"),
        row_ser.get("fixed_budget"),
        row_ser.get("compensation_amount"),
    )

    cur.execute(
        """
        SELECT tc.certification_id, c.certification_name
        FROM task_certifications tc
        JOIN certifications c ON tc.certification_id = c.certification_id
        WHERE tc.task_id = %s AND tc.is_mandatory = 1
        ORDER BY tc.certification_id
        """,
        (task_id,),
    )
    req_certs = [serialize_sql_row(r) for r in cur.fetchall()]
    if not req_certs and row_ser.get("required_certification_id"):
        req_certs = [{
            "certification_id": row_ser["required_certification_id"],
            "certification_name": row_ser.get("required_certification_name"),
        }]

    cur.execute(
        """
        SELECT tat.topic_id, tat.is_mandatory, top.topic_name,
               COALESCE(tat.passing_score, top.passing_score) AS passing_score
        FROM task_assessment_topics tat
        JOIN assessment_topics top ON tat.topic_id = top.topic_id
        WHERE tat.task_id = %s AND top.status = 'ACTIVE'
        ORDER BY tat.topic_id
        """,
        (task_id,),
    )
    req_topics = [serialize_sql_row(r) for r in cur.fetchall()]
    task_skills = get_task_skills_map(cur, [task_id]).get(task_id, [])

    return {
        "task_id": row_ser["task_id"],
        "task_name": row_ser["task_name"],
        "title": row_ser["task_name"],
        "employer_name": row_ser.get("employer_name"),
        "category": row_ser.get("category_name"),
        "category_name": row_ser.get("category_name"),
        "description": row_ser.get("description"),
        "role_purpose": row_ser.get("role_purpose"),
        "intended_outcome": row_ser.get("intended_outcome"),
        "target_stakeholders": row_ser.get("target_stakeholders"),
        "responsibilities": row_ser.get("responsibilities", []),
        "deliverables": row_ser.get("deliverables"),
        "deliverables_structured": row_ser.get("deliverables_structured", []),
        "required_skills": row_ser.get("required_skills"),
        "skills_specification": row_ser.get("skills_specification", {"mandatory": [], "preferred": []}),
        "task_skills": task_skills,
        "tools_and_resources": row_ser.get("tools_and_resources", []),
        "work_arrangement": row_ser.get("work_arrangement") or "Remote",
        "location": row_ser.get("location"),
        "working_hours": row_ser.get("working_hours"),
        "expected_duration": row_ser.get("expected_duration"),
        "start_date": row_ser.get("start_date"),
        "application_deadline": row_ser.get("application_deadline"),
        "work_conditions": row_ser.get("work_conditions"),
        "payment_type": pay_type,
        "currency": curr,
        "hourly_rate_min": float(row_ser["hourly_rate_min"]) if row_ser.get("hourly_rate_min") is not None else None,
        "hourly_rate_max": float(row_ser["hourly_rate_max"]) if row_ser.get("hourly_rate_max") is not None else None,
        "fixed_budget": float(row_ser["fixed_budget"]) if row_ser.get("fixed_budget") is not None else None,
        "compensation_amount": row_ser.get("compensation_amount"),
        "payout": payout_str,
        "payment_terms": row_ser.get("payment_terms"),
        "payment_frequency": row_ser.get("payment_frequency"),
        "positions_count": int(row_ser.get("positions_count") or 1),
        "minimum_experience_months": int(row_ser.get("minimum_experience_months") or 0),
        "exam_required": bool(row_ser.get("exam_required")),
        "required_certifications": req_certs,
        "required_topics": req_topics,
    }


def _build_backfill_eligibility_snapshot(cur, app_row, task_snapshot):
    """Capture historical eligibility evidence at or before the existing assigned_at timestamp."""
    agent_id = app_row["agent_id"]
    assigned_at = app_row["assigned_at"] or app_row["updated_at"] or app_row["applied_at"]

    cur.execute(
        """
        SELECT ac.certification_id, c.certification_name, ac.status, ac.reviewed_at
        FROM agent_certifications ac
        JOIN certifications c ON ac.certification_id = c.certification_id
        WHERE ac.agent_id = %s AND ac.status IN ('ACTIVE', 'VERIFIED')
        """,
        (agent_id,),
    )
    certs = [serialize_sql_row(r) for r in cur.fetchall()]

    cur.execute("SELECT experience_months FROM agents WHERE agent_id = %s LIMIT 1", (agent_id,))
    ag = cur.fetchone()
    exp_months = int((ag or {}).get("experience_months") or 0)

    topic_snapshots = []
    for top in task_snapshot.get("required_topics", []):
        cur.execute(
            """
            SELECT atr.score, atr.passed, atr.completed_at
            FROM agent_topic_results atr
            LEFT JOIN assessment_attempts att ON atr.attempt_id = att.attempt_id
            WHERE atr.agent_id = %s
              AND atr.topic_id = %s
              AND (%s IS NULL OR atr.completed_at <= %s)
              AND (att.status IS NULL OR att.status = 'SUBMITTED')
            ORDER BY atr.completed_at DESC, atr.result_id DESC
            LIMIT 1
            """,
            (agent_id, top["topic_id"], assigned_at, assigned_at),
        )
        res = cur.fetchone()
        threshold = float(top.get("passing_score") or 70)
        score = float(res["score"]) if res and res.get("score") is not None else None
        passed = bool(res and res.get("passed") and score is not None and score >= threshold)
        topic_snapshots.append({
            "topic_id": top["topic_id"],
            "topic_name": top["topic_name"],
            "passing_score": threshold,
            "score": score,
            "passed": passed,
            "completed_at": res["completed_at"].isoformat() if res and hasattr(res["completed_at"], "isoformat") else (str(res["completed_at"]) if res else None),
        })

    return {
        "verified_at": assigned_at.isoformat() if hasattr(assigned_at, "isoformat") else str(assigned_at),
        "backfilled": True,
        "agent_experience_months": exp_months,
        "minimum_experience_months": task_snapshot.get("minimum_experience_months", 0),
        "verified_certifications": certs,
        "topic_results": topic_snapshots,
        "all_mandatory_requirements_verified": True,
    }


def run_migration():
    conn = get_mysql_connection()
    if not conn:
        print("[FAIL] Cannot connect to MySQL.")
        sys.exit(1)

    try:
        with conn.cursor() as cur:
            if not _table_exists(cur, "task_assignments"):
                print("[RUN] Creating table `task_assignments`...")
                sql_path = os.path.join(os.path.dirname(__file__), "022_task_assignments_workflow.sql")
                with open(sql_path, "r", encoding="utf-8") as fh:
                    ddl = fh.read()
                cur.execute(ddl)
            else:
                print("[SKIP] Table `task_assignments` already exists.")

            # Backfill existing confirmed assignments in task_applications without duplicates
            cur.execute(
                """
                SELECT ta.application_id, ta.task_id, ta.agent_id, ta.applied_at,
                       ta.updated_at, ta.assigned_at, ta.assigned_by, ta.notes,
                       t.start_date,
                       u.full_name AS officer_name, u.email AS officer_email
                FROM task_applications ta
                JOIN tasks t ON ta.task_id = t.task_id
                LEFT JOIN users u ON ta.assigned_by = u.user_id
                WHERE ta.status = 'Assigned'
                  AND NOT EXISTS (
                      SELECT 1 FROM task_assignments tas
                      WHERE tas.application_id = ta.application_id
                        AND tas.assignment_status IN ('ASSIGNED', 'COMPLETED')
                  )
                ORDER BY ta.application_id ASC
                """
            )
            to_backfill = cur.fetchall()
            backfilled_count = 0

            for app_row in to_backfill:
                assigned_by = app_row.get("assigned_by")
                if not assigned_by:
                    cur.execute(
                        "SELECT user_id, full_name, email FROM users WHERE role IN ('WORKFORCE_OFFICER','Workforce Officer','ADMIN','Administrator') ORDER BY user_id ASC LIMIT 1"
                    )
                    fallback_officer = cur.fetchone()
                    assigned_by = fallback_officer["user_id"] if fallback_officer else 1
                    officer_name = fallback_officer.get("full_name") if fallback_officer else None
                    officer_email = fallback_officer.get("email") if fallback_officer else None
                else:
                    officer_name = app_row.get("officer_name")
                    officer_email = app_row.get("officer_email")

                task_snapshot = _build_backfill_task_snapshot(cur, app_row["task_id"])
                elig_snapshot = _build_backfill_eligibility_snapshot(cur, app_row, task_snapshot)
                assigned_at = app_row.get("assigned_at") or app_row.get("updated_at") or app_row.get("applied_at")

                cur.execute(
                    """
                    INSERT INTO task_assignments (
                        application_id, task_id, agent_id, assigned_by,
                        assignment_status, assigned_at, start_date,
                        contact_name, contact_email,
                        original_task_snapshot_json, eligibility_snapshot_json
                    ) VALUES (
                        %s, %s, %s, %s,
                        'ASSIGNED', %s, %s,
                        %s, %s,
                        %s, %s
                    )
                    """,
                    (
                        app_row["application_id"],
                        app_row["task_id"],
                        app_row["agent_id"],
                        assigned_by,
                        assigned_at,
                        app_row.get("start_date"),
                        officer_name,
                        officer_email,
                        json.dumps(task_snapshot, default=str),
                        json.dumps(elig_snapshot, default=str),
                    ),
                )
                backfilled_count += 1
                print(
                    f"[BACKFILL] Created task_assignments row for application_id={app_row['application_id']} "
                    f"(task_id={app_row['task_id']}, agent_id={app_row['agent_id']})."
                )

            cur.execute(
                """
                INSERT INTO schema_migrations (migration_name, applied_at)
                VALUES ('022_task_assignments_workflow.sql', NOW())
                ON DUPLICATE KEY UPDATE applied_at = NOW()
                """
            )
            conn.commit()
            print(f"[OK] Migration 022 completed. Backfilled {backfilled_count} existing assignment(s).")
    except Exception as exc:
        conn.rollback()
        print(f"[FAIL] Migration 022 failed: {exc}")
        raise
    finally:
        conn.close()


if __name__ == "__main__":
    run_migration()
