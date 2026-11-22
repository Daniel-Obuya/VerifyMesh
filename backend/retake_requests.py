"""
VerifyMesh — Assessment Retake Request & Workforce Officer Review Service
"""

from backend.db import (
    get_mysql_connection,
    serialize_sql_row,
    log_audit_event,
    admin_override_assessment_attempt,
)


def create_retake_request(user_id, topic_id, reason):
    clean_reason = str(reason or "").strip()
    if len(clean_reason) < 10:
        raise ValueError("Please provide a brief explanation (at least 10 characters) for your retake request.")

    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable")
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT agent_id FROM agents WHERE user_id = %s", (int(user_id),))
            ag = cur.fetchone()
            if not ag:
                raise ValueError("Agent profile not found.")
            agent_id = ag["agent_id"]

            cur.execute(
                "SELECT topic_id, topic_name FROM assessment_topics WHERE topic_id = %s",
                (int(topic_id),),
            )
            topic = cur.fetchone()
            if not topic:
                raise ValueError("Assessment topic not found.")

            cur.execute(
                """
                SELECT request_id
                FROM assessment_retake_requests
                WHERE agent_id = %s AND topic_id = %s AND status = 'PENDING'
                LIMIT 1
                """,
                (agent_id, int(topic_id)),
            )
            if cur.fetchone():
                raise ValueError("You already have a pending retake request for this topic.")

            cur.execute(
                """
                INSERT INTO assessment_retake_requests (agent_id, topic_id, reason, status)
                VALUES (%s, %s, %s, 'PENDING')
                """,
                (agent_id, int(topic_id), clean_reason),
            )
            req_id = cur.lastrowid

            log_audit_event(
                user_id,
                "ASSESSMENT_RETAKE_REQUESTED",
                "assessment_retake_requests",
                req_id,
                f"Agent requested retake for topic '{topic['topic_name']}': {clean_reason[:150]}",
                cursor=cur,
            )
            conn.commit()
            return {
                "request_id": req_id,
                "agent_id": agent_id,
                "topic_id": int(topic_id),
                "topic_name": topic["topic_name"],
                "status": "PENDING",
                "reason": clean_reason,
            }
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def get_agent_retake_requests(user_id, topic_id=None):
    conn = get_mysql_connection()
    if not conn:
        return []
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT agent_id FROM agents WHERE user_id = %s", (int(user_id),))
            ag = cur.fetchone()
            if not ag:
                return []
            agent_id = ag["agent_id"]

            params = [agent_id]
            topic_filter = ""
            if topic_id is not None:
                topic_filter = "AND rr.topic_id = %s"
                params.append(int(topic_id))

            cur.execute(
                f"""
                SELECT
                    rr.request_id,
                    rr.agent_id,
                    rr.topic_id,
                    top.topic_name,
                    rr.reason,
                    rr.status,
                    rr.review_notes,
                    rr.reviewed_at,
                    rr.created_at,
                    rev.full_name AS reviewer_name
                FROM assessment_retake_requests rr
                JOIN assessment_topics top ON rr.topic_id = top.topic_id
                LEFT JOIN users rev ON rr.reviewed_by = rev.user_id
                WHERE rr.agent_id = %s {topic_filter}
                ORDER BY rr.created_at DESC, rr.request_id DESC
                """,
                tuple(params),
            )
            return [serialize_sql_row(r) for r in cur.fetchall()]
    finally:
        conn.close()


def get_admin_retake_requests(status_filter=None):
    conn = get_mysql_connection()
    if not conn:
        return []
    try:
        with conn.cursor() as cur:
            params = []
            where_clause = ""
            if status_filter and status_filter in ("PENDING", "APPROVED", "DENIED"):
                where_clause = "WHERE rr.status = %s"
                params.append(status_filter)

            cur.execute(
                f"""
                SELECT
                    rr.request_id,
                    rr.agent_id,
                    rr.topic_id,
                    top.topic_name,
                    top.passing_score,
                    rr.reason,
                    rr.status,
                    rr.review_notes,
                    rr.reviewed_at,
                    rr.created_at,
                    u.full_name AS agent_name,
                    u.email AS agent_email,
                    rev.full_name AS reviewer_name,
                    (
                        SELECT COUNT(*)
                        FROM assessment_attempts aa
                        WHERE aa.agent_id = rr.agent_id
                          AND aa.topic_id = rr.topic_id
                          AND aa.status != 'CANCELLED'
                    ) AS attempts_used
                FROM assessment_retake_requests rr
                JOIN agents a ON rr.agent_id = a.agent_id
                JOIN users u ON a.user_id = u.user_id
                JOIN assessment_topics top ON rr.topic_id = top.topic_id
                LEFT JOIN users rev ON rr.reviewed_by = rev.user_id
                {where_clause}
                ORDER BY
                    CASE WHEN rr.status = 'PENDING' THEN 0 ELSE 1 END,
                    rr.created_at DESC,
                    rr.request_id DESC
                """,
                tuple(params),
            )
            return [serialize_sql_row(r) for r in cur.fetchall()]
    finally:
        conn.close()


def review_retake_request(admin_user_id, request_id, decision, review_notes=None):
    dec = str(decision or "").strip().upper()
    if dec not in ("APPROVED", "DENIED"):
        raise ValueError("Decision must be 'APPROVED' or 'DENIED'.")

    clean_notes = str(review_notes or "").strip()
    if dec == "DENIED" and not clean_notes:
        raise ValueError("A reason is required when denying a retake request.")

    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable")
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT rr.request_id, rr.agent_id, rr.topic_id, rr.status, top.topic_name
                FROM assessment_retake_requests rr
                JOIN assessment_topics top ON rr.topic_id = top.topic_id
                WHERE rr.request_id = %s
                """,
                (int(request_id),),
            )
            req = cur.fetchone()
            if not req:
                raise ValueError("Retake request not found.")
            if req["status"] != "PENDING":
                raise ValueError(f"Retake request has already been {req['status'].lower()}.")

            if dec == "APPROVED":
                override_reason = clean_notes or "Approved agent retake appeal"
                ok, msg = admin_override_assessment_attempt(
                    admin_user_id=admin_user_id,
                    agent_id=req["agent_id"],
                    topic_id=req["topic_id"],
                    action="GRANT_EXTRA_ATTEMPT",
                    reason=override_reason,
                )
                if not ok:
                    raise ValueError(msg)

            cur.execute(
                """
                UPDATE assessment_retake_requests
                SET status = %s,
                    reviewed_by = %s,
                    review_notes = %s,
                    reviewed_at = NOW()
                WHERE request_id = %s
                """,
                (dec, int(admin_user_id), clean_notes or None, int(request_id)),
            )

            log_audit_event(
                admin_user_id,
                f"ASSESSMENT_RETAKE_{dec}",
                "assessment_retake_requests",
                int(request_id),
                f"Workforce Officer {dec.lower()} retake request for topic '{req['topic_name']}': {clean_notes or 'Approved'}",
                cursor=cur,
            )
            conn.commit()
            return {
                "request_id": int(request_id),
                "status": dec,
                "agent_id": req["agent_id"],
                "topic_id": req["topic_id"],
            }
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
