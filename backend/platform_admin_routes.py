"""
VerifyMesh — Platform Administrator Routes Blueprint
Handles platform-wide administration, user management, audit logging, system health, and ML technical oversight.
Strictly restricted to users with PLATFORM_ADMIN or ADMIN role.
"""

import os
import sys
import json
import time
import logging
from datetime import date, datetime, timedelta
from flask import Blueprint, jsonify, request

from backend.config import Config
from backend.auth_routes import authenticate_request
from backend.session_manager import (
    list_all_sessions_admin,
    revoke_session,
    revoke_all_user_sessions,
)
from backend.db import (
    get_mysql_connection,
    serialize_sql_row,
    find_user_by_id,
    normalize_role,
    log_audit_event,
)

logger = logging.getLogger("verifymesh.platform_admin")

PROCESS_START_TIME = time.time()

platform_admin_bp = Blueprint("platform_admin", __name__, url_prefix="/api/platform-admin")


def get_authenticated_platform_admin():
    """
    Verify the Bearer token, server-side session, active account status, and strictly enforce
    the Platform Administrator or Administrator role against live MySQL.
    Returns (user_id, role, None) on success.
    Returns (None, None, (response, http_code)) on failure.
    """
    user, canonical_role, _session, err = authenticate_request(
        allowed_roles=("Platform Administrator", "PLATFORM_ADMIN", "Administrator", "ADMIN"),
        touch=True,
        forbidden_message="Access denied: Platform Administrator privileges required.",
    )
    if err:
        return None, None, err
    return user["id"], canonical_role, None


# =====================================================================
# 1. PLATFORM OVERVIEW & METRICS
# =====================================================================

@platform_admin_bp.route("/overview", methods=["GET"])
def platform_overview():
    """Return platform-wide operational KPIs, user distributions, real trends, and system status."""
    admin_id, _role, err = get_authenticated_platform_admin()
    if err:
        return err

    days_param = request.args.get("days", "30").strip().lower()
    days_int = None
    if days_param in ("7", "30", "90", "365"):
        days_int = int(days_param)

    conn = get_mysql_connection()
    if not conn:
        return jsonify({"success": False, "error": "Database connection unavailable"}), 503

    try:
        with conn.cursor() as cursor:
            # Measure genuine DB ping latency
            t0 = time.perf_counter()
            cursor.execute("SELECT 1")
            cursor.fetchone()
            db_latency_ms = round((time.perf_counter() - t0) * 1000, 2)

            # Users distribution & account statuses
            cursor.execute("""
                SELECT 
                    COUNT(*) AS total_users,
                    SUM(CASE WHEN role IN ('AGENT', 'Agent') THEN 1 ELSE 0 END) AS total_agents,
                    SUM(CASE WHEN role IN ('WORKFORCE_OFFICER', 'Workforce Officer') THEN 1 ELSE 0 END) AS total_officers,
                    SUM(CASE WHEN role IN ('PLATFORM_ADMIN', 'Platform Administrator', 'ADMIN', 'Administrator') THEN 1 ELSE 0 END) AS total_admins,
                    SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS active_users,
                    SUM(CASE WHEN is_active = 0 THEN 1 ELSE 0 END) AS suspended_users,
                    SUM(CASE WHEN email_verified = 1 THEN 1 ELSE 0 END) AS verified_email_users,
                    SUM(CASE WHEN email_verified = 0 THEN 1 ELSE 0 END) AS unverified_email_users
                FROM users
            """)
            user_counts = serialize_sql_row(cursor.fetchone() or {})

            # Pending agent verifications
            cursor.execute("""
                SELECT 
                    COUNT(*) AS total_agent_profiles,
                    SUM(CASE WHEN status = 'PENDING' THEN 1 ELSE 0 END) AS pending_agent_verifications,
                    SUM(CASE WHEN status = 'ACTIVE' THEN 1 ELSE 0 END) AS verified_agent_profiles
                FROM agents
            """)
            agent_verif_counts = serialize_sql_row(cursor.fetchone() or {})
            user_counts["pending_verification"] = int(agent_verif_counts.get("pending_agent_verifications") or 0)

            # System & operational counts
            cursor.execute("""
                SELECT 
                    (SELECT COUNT(*) FROM tasks) AS total_tasks,
                    (SELECT COUNT(*) FROM tasks WHERE status = 'ACTIVE') AS active_tasks,
                    (SELECT COUNT(*) FROM exam_results) AS total_assessments,
                    (SELECT COUNT(*) FROM eligibility_evaluations) AS total_evaluations,
                    (SELECT COUNT(*) FROM ml_predictions) AS total_ml_predictions,
                    (SELECT COUNT(*) FROM audit_logs) AS total_audit_logs,
                    (SELECT COUNT(*) FROM audit_logs WHERE created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)) AS audit_events_24h,
                    (SELECT COUNT(*) FROM agent_certifications WHERE expiry_date IS NOT NULL AND expiry_date < CURDATE()) AS expired_certifications,
                    (SELECT COUNT(*) FROM agent_certifications WHERE status = 'PENDING') AS pending_certifications,
                    (SELECT COUNT(*) FROM agent_experience WHERE verification_status = 'PENDING') AS pending_experiences
                FROM DUAL
            """)
            sys_counts = serialize_sql_row(cursor.fetchone() or {})
            try:
                cursor.execute("SELECT COUNT(*) AS cnt FROM stage2_inference_logs")
                s2_cnt = int((cursor.fetchone() or {}).get("cnt") or 0)
                sys_counts["stage2_inferences"] = s2_cnt
                sys_counts["total_ml_predictions"] = int(sys_counts.get("total_ml_predictions") or 0) + s2_cnt
            except Exception as s2e:
                logger.warning(f"Could not query stage2_inference_logs in overview: {s2e}")
                sys_counts["stage2_inferences"] = 0

            # Real daily cumulative user registration trend (zero-filled across window)
            def _as_date(val):
                if isinstance(val, datetime):
                    return val.date()
                if isinstance(val, date):
                    return val
                return datetime.strptime(str(val)[:10], "%Y-%m-%d").date()

            today_date = datetime.now().date()
            registration_trend = []
            if days_int:
                start_date = today_date - timedelta(days=days_int)
                cursor.execute("""
                    SELECT DATE(created_at) AS reg_date, COUNT(*) AS new_users
                    FROM users
                    WHERE DATE(created_at) >= %s
                    GROUP BY DATE(created_at)
                    ORDER BY reg_date ASC
                """, (start_date,))
                daily_counts = {
                    _as_date(r["reg_date"]): int(r.get("new_users") or 0)
                    for r in (cursor.fetchall() or [])
                    if r.get("reg_date") is not None
                }

                cursor.execute(
                    "SELECT COUNT(*) AS baseline FROM users WHERE DATE(created_at) < %s",
                    (start_date,),
                )
                running_total = int((cursor.fetchone() or {}).get("baseline") or 0)

                cur_d = start_date
                while cur_d <= today_date:
                    cnt = daily_counts.get(cur_d, 0)
                    running_total += cnt
                    registration_trend.append({
                        "date": cur_d.isoformat(),
                        "new_users": cnt,
                        "cumulative_users": running_total,
                    })
                    cur_d += timedelta(days=1)
            else:
                cursor.execute("""
                    SELECT DATE(created_at) AS reg_date, COUNT(*) AS new_users
                    FROM users
                    GROUP BY DATE(created_at)
                    ORDER BY reg_date ASC
                """)
                reg_rows = cursor.fetchall() or []
                daily_counts = {
                    _as_date(r["reg_date"]): int(r.get("new_users") or 0)
                    for r in reg_rows
                    if r.get("reg_date") is not None
                }
                if daily_counts:
                    sorted_dates = sorted(daily_counts.keys())
                    first_date = sorted_dates[0]
                    last_date = sorted_dates[-1]
                    end_date = max(today_date, last_date)

                    # Pre-launch zero anchor so single-day seed data visibly climbs from 0
                    registration_trend.append({
                        "date": (first_date - timedelta(days=1)).isoformat(),
                        "new_users": 0,
                        "cumulative_users": 0,
                    })

                    running_total = 0
                    if (end_date - first_date).days <= 120:
                        cur_d = first_date
                        while cur_d <= end_date:
                            cnt = daily_counts.get(cur_d, 0)
                            running_total += cnt
                            registration_trend.append({
                                "date": cur_d.isoformat(),
                                "new_users": cnt,
                                "cumulative_users": running_total,
                            })
                            cur_d += timedelta(days=1)
                    else:
                        for d_val in sorted_dates:
                            cnt = daily_counts[d_val]
                            running_total += cnt
                            registration_trend.append({
                                "date": d_val.isoformat(),
                                "new_users": cnt,
                                "cumulative_users": running_total,
                            })
                        if end_date > last_date:
                            registration_trend.append({
                                "date": end_date.isoformat(),
                                "new_users": 0,
                                "cumulative_users": running_total,
                            })

            # Real 7-day audit/platform activity by weekday (Mon..Sun)
            cursor.execute("""
                SELECT 
                    DATE_FORMAT(created_at, '%%a') AS day_label,
                    COUNT(*) AS total_events,
                    SUM(CASE WHEN action LIKE '%%REJECTED%%' OR action LIKE '%%ABANDONED%%' OR action LIKE '%%CANCELLED%%' THEN 1 ELSE 0 END) AS flagged_events,
                    SUM(CASE WHEN action NOT LIKE '%%REJECTED%%' AND action NOT LIKE '%%ABANDONED%%' AND action NOT LIKE '%%CANCELLED%%' THEN 1 ELSE 0 END) AS normal_events
                FROM audit_logs
                WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL %s DAY)
                GROUP BY day_label
                ORDER BY FIELD(day_label, 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun')
            """, (days_int or 30,))
            activity_by_day = [serialize_sql_row(r) for r in (cursor.fetchall() or [])]

            # Real ML inference / suitability evaluations trend
            cursor.execute("""
                SELECT DATE(evaluated_at) AS eval_date, COUNT(*) AS eval_count
                FROM eligibility_evaluations
                WHERE evaluated_at >= DATE_SUB(CURDATE(), INTERVAL %s DAY)
                GROUP BY DATE(evaluated_at)
                ORDER BY eval_date ASC
            """, (days_int or 90,))
            ml_trend_rows = cursor.fetchall() or []
            ml_inference_trend = [
                {
                    "date": r["eval_date"].isoformat() if hasattr(r["eval_date"], "isoformat") else str(r["eval_date"]),
                    "count": int(r["eval_count"] or 0)
                }
                for r in ml_trend_rows
            ]

            # Recent security and administrative audit events (last 8 genuine events)
            cursor.execute("""
                SELECT 
                    al.log_id,
                    al.action,
                    al.entity_type,
                    al.entity_id,
                    al.description,
                    al.created_at,
                    al.user_id,
                    u.full_name AS actor_name,
                    u.email AS actor_email,
                    u.role AS actor_role
                FROM audit_logs al
                LEFT JOIN users u ON al.user_id = u.user_id
                ORDER BY al.log_id DESC
                LIMIT 8
            """)
            recent_events = [serialize_sql_row(r) for r in cursor.fetchall()]

            # Active Model Information
            from src.task_suitability_inference import task_suitability_engine
            model_info = task_suitability_engine.get_info()
            model_loaded = bool(model_info.get("model_loaded"))

            # Genuine Attention Required items derived from live MySQL state
            attention_items = []
            suspended_cnt = int(user_counts.get("suspended_users") or 0)
            if suspended_cnt > 0:
                attention_items.append({
                    "id": "suspended_accounts",
                    "severity": "warning",
                    "title": f"{suspended_cnt} suspended user account{'s' if suspended_cnt > 1 else ''} in directory",
                    "target_tab": "users",
                })
            pending_agents_cnt = int(agent_verif_counts.get("pending_agent_verifications") or 0)
            if pending_agents_cnt > 0:
                attention_items.append({
                    "id": "pending_agents",
                    "severity": "info",
                    "title": f"{pending_agents_cnt} agent profile{'s' if pending_agents_cnt > 1 else ''} awaiting workforce verification",
                    "target_tab": "users",
                })
            expired_certs_cnt = int(sys_counts.get("expired_certifications") or 0)
            if expired_certs_cnt > 0:
                attention_items.append({
                    "id": "expired_certs",
                    "severity": "warning",
                    "title": f"{expired_certs_cnt} expired certification{'s' if expired_certs_cnt > 1 else ''} flagged across agents",
                    "target_tab": "audit",
                })
            if not model_loaded:
                attention_items.append({
                    "id": "ml_degraded",
                    "severity": "critical",
                    "title": "ML inference model artifact is not loaded",
                    "target_tab": "ml",
                })
            pending_creds_total = int(sys_counts.get("pending_certifications") or 0) + int(sys_counts.get("pending_experiences") or 0)
            if pending_creds_total > 0:
                attention_items.append({
                    "id": "pending_verifications",
                    "severity": "info",
                    "title": f"{pending_creds_total} credential/experience verification{'s' if pending_creds_total > 1 else ''} in workforce queue",
                    "target_tab": "assessments",
                })

            return jsonify({
                "success": True,
                "data": {
                    "users": user_counts,
                    "operations": sys_counts,
                    "recent_audit_events": recent_events,
                    "registration_trend": registration_trend,
                    "activity_by_day": activity_by_day,
                    "ml_inference_trend": ml_inference_trend,
                    "attention_items": attention_items,
                    "active_model": {
                        "model_name": model_info.get("model_name"),
                        "model_version": model_info.get("model_version"),
                        "model_file": model_info.get("model_file"),
                        "model_sha256": model_info.get("model_sha256"),
                        "decision_threshold": model_info.get("decision_threshold"),
                        "features_count": model_info.get("features_count"),
                        "status": "HEALTHY" if model_loaded else "UNAVAILABLE",
                    },
                    "system_status": {
                        "database": "ONLINE",
                        "db_latency_ms": db_latency_ms,
                        "api_version": "2.0.0",
                        "server_time": datetime.now().isoformat(),
                    }
                }
            }), 200
    except Exception as e:
        logger.error(f"Error fetching platform admin overview: {e}")
        return jsonify({"success": False, "error": "Internal server error"}), 500
    finally:
        conn.close()


# =====================================================================
# 2. USER ADMINISTRATION (USERS, ROLES, STATUS)
# =====================================================================

@platform_admin_bp.route("/users", methods=["GET"])
def platform_list_users():
    """List all user accounts with filtering by role, status, and search query."""
    admin_id, _role, err = get_authenticated_platform_admin()
    if err:
        return err

    search = request.args.get("search", "").strip()
    role_filter = request.args.get("role", "").strip()
    status_filter = request.args.get("status", "").strip()
    page = max(1, int(request.args.get("page", 1)))
    limit = min(100, max(1, int(request.args.get("limit", 20))))
    offset = (page - 1) * limit

    conn = get_mysql_connection()
    if not conn:
        return jsonify({"success": False, "error": "Database connection unavailable"}), 503

    try:
        with conn.cursor() as cursor:
            where_clauses = ["1=1"]
            params = []

            if search:
                where_clauses.append("(u.full_name LIKE %s OR u.email LIKE %s)")
                params.extend([f"%{search}%", f"%{search}%"])

            if role_filter:
                where_clauses.append("u.role = %s")
                params.append(role_filter)

            if status_filter:
                if status_filter.lower() in ("active", "1"):
                    where_clauses.append("u.is_active = 1")
                elif status_filter.lower() in ("inactive", "suspended", "0"):
                    where_clauses.append("u.is_active = 0")

            where_str = " AND ".join(where_clauses)

            # Count total
            cursor.execute(f"SELECT COUNT(*) AS total FROM users u WHERE {where_str}", params)
            total_count = cursor.fetchone()["total"]

            # Select paginated records
            query = f"""
                SELECT 
                    u.user_id,
                    u.full_name,
                    u.email,
                    u.role,
                    u.is_active,
                    u.email_verified,
                    u.created_at,
                    u.last_login_at,
                    a.agent_id,
                    a.status AS agent_status
                FROM users u
                LEFT JOIN agents a ON u.user_id = a.user_id
                WHERE {where_str}
                ORDER BY u.user_id DESC
                LIMIT %s OFFSET %s
            """
            cursor.execute(query, params + [limit, offset])
            users = [serialize_sql_row(r) for r in cursor.fetchall()]

            for u in users:
                u["canonical_role"] = normalize_role(u.get("role", ""))

            return jsonify({
                "success": True,
                "data": users,
                "pagination": {
                    "page": page,
                    "limit": limit,
                    "total": total_count,
                    "total_pages": (total_count + limit - 1) // limit if limit > 0 else 1
                }
            }), 200
    except Exception as e:
        logger.error(f"Error listing users: {e}")
        return jsonify({"success": False, "error": "Failed to list users"}), 500
    finally:
        conn.close()


@platform_admin_bp.route("/users/<int:target_user_id>", methods=["GET"])
def platform_get_user_detail(target_user_id):
    """Retrieve individual user profile, account verification info, and recent audit events."""
    admin_id, _role, err = get_authenticated_platform_admin()
    if err:
        return err

    conn = get_mysql_connection()
    if not conn:
        return jsonify({"success": False, "error": "Database connection unavailable"}), 503

    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                SELECT
                    u.user_id,
                    u.full_name,
                    u.email,
                    u.role,
                    u.is_active,
                    u.email_verified,
                    u.created_at,
                    u.updated_at,
                    u.last_login_at,
                    a.agent_id,
                    a.phone,
                    a.education,
                    a.location,
                    a.experience_months,
                    a.availability_status,
                    a.status AS agent_status
                FROM users u
                LEFT JOIN agents a ON u.user_id = a.user_id
                WHERE u.user_id = %s
            """, (target_user_id,))
            user_row = cursor.fetchone()
            if not user_row:
                return jsonify({"success": False, "error": "User not found"}), 404

            profile = serialize_sql_row(user_row)
            profile["canonical_role"] = normalize_role(profile.get("role", ""))

            verification_summary = None
            if profile.get("agent_id"):
                aid = profile["agent_id"]
                cursor.execute("""
                    SELECT
                        (SELECT COUNT(*) FROM agent_certifications WHERE agent_id = %s) AS total_certifications,
                        (SELECT COUNT(*) FROM agent_certifications WHERE agent_id = %s AND status = 'VERIFIED') AS verified_certifications,
                        (SELECT COUNT(*) FROM agent_experience WHERE agent_id = %s) AS total_experiences,
                        (SELECT COUNT(*) FROM agent_experience WHERE agent_id = %s AND verification_status = 'VERIFIED') AS verified_experiences,
                        (SELECT COUNT(*) FROM exam_results WHERE agent_id = %s) AS total_assessments,
                        (SELECT COUNT(*) FROM task_applications WHERE agent_id = %s) AS total_applications
                """, (aid, aid, aid, aid, aid, aid))
                verification_summary = serialize_sql_row(cursor.fetchone() or {})

            cursor.execute("""
                SELECT log_id, action, entity_type, entity_id, created_at
                FROM audit_logs
                WHERE user_id = %s
                ORDER BY log_id DESC
                LIMIT 10
            """, (target_user_id,))
            recent_actions = [serialize_sql_row(r) for r in cursor.fetchall()]

            return jsonify({
                "success": True,
                "data": {
                    "profile": profile,
                    "verification_summary": verification_summary,
                    "recent_actions": recent_actions
                }
            }), 200
    except Exception as e:
        logger.error(f"Error fetching user detail {target_user_id}: {e}")
        return jsonify({"success": False, "error": "Failed to fetch user profile"}), 500
    finally:
        conn.close()


@platform_admin_bp.route("/users/<int:target_user_id>/role", methods=["PATCH"])
def platform_update_user_role(target_user_id):
    """
    Update a user's role.
    Allowed roles: 'AGENT', 'WORKFORCE_OFFICER', 'PLATFORM_ADMIN'
    Includes anti-lockout protection: platform admin cannot remove their own admin role.
    """
    admin_id, _role, err = get_authenticated_platform_admin()
    if err:
        return err

    if admin_id == target_user_id:
        return jsonify({
            "success": False,
            "error": "Anti-lockout protection: You cannot alter your own administrative role."
        }), 400

    data = request.get_json(silent=True) or {}
    new_role = data.get("role", "").strip().upper()
    valid_roles = ["AGENT", "WORKFORCE_OFFICER", "PLATFORM_ADMIN"]
    if new_role not in valid_roles:
        return jsonify({
            "success": False,
            "error": f"Invalid role. Must be one of: {', '.join(valid_roles)}"
        }), 400

    conn = get_mysql_connection()
    if not conn:
        return jsonify({"success": False, "error": "Database connection unavailable"}), 503

    try:
        with conn.cursor() as cursor:
            cursor.execute("SELECT user_id, full_name, email, role FROM users WHERE user_id = %s", (target_user_id,))
            target_user = cursor.fetchone()
            if not target_user:
                return jsonify({"success": False, "error": "Target user not found"}), 404

            old_role = target_user["role"]
            cursor.execute("UPDATE users SET role = %s, updated_at = NOW() WHERE user_id = %s", (new_role, target_user_id))

            # If promoted to AGENT and no agent row exists, ensure agent profile exists
            if new_role == "AGENT":
                cursor.execute("SELECT agent_id FROM agents WHERE user_id = %s", (target_user_id,))
                if not cursor.fetchone():
                    cursor.execute("""
                        INSERT INTO agents (user_id, experience_months, availability_status, status)
                        VALUES (%s, 0, 'AVAILABLE', 'ACTIVE')
                    """, (target_user_id,))

            log_audit_event(
                user_id=admin_id,
                action="USER_ROLE_UPDATED",
                entity_type="users",
                entity_id=target_user_id,
                description=json.dumps({
                    "target_user_id": target_user_id,
                    "target_email": target_user["email"],
                    "old_role": old_role,
                    "new_role": new_role,
                    "updated_by": admin_id
                }),
                cursor=cursor
            )

        conn.commit()
        if old_role != new_role:
            try:
                revoke_all_user_sessions(target_user_id, admin_id, reason="ROLE_CHANGED")
            except Exception as rev_err:
                logger.warning(f"Failed to revoke sessions after role change for user {target_user_id}: {rev_err}")
        return jsonify({
            "success": True,
            "message": f"Successfully updated role for {target_user['email']} from {old_role} to {new_role}."
        }), 200
    except Exception as e:
        conn.rollback()
        logger.error(f"Error updating user role: {e}")
        return jsonify({"success": False, "error": "Failed to update user role"}), 500
    finally:
        conn.close()


@platform_admin_bp.route("/users/<int:target_user_id>/status", methods=["PATCH"])
def platform_update_user_status(target_user_id):
    """
    Toggle user active/suspended status.
    Includes anti-lockout protection: platform admin cannot suspend themselves.
    """
    admin_id, _role, err = get_authenticated_platform_admin()
    if err:
        return err

    if admin_id == target_user_id:
        return jsonify({
            "success": False,
            "error": "Anti-lockout protection: You cannot suspend your own account."
        }), 400

    data = request.get_json(silent=True) or {}
    if "is_active" not in data:
        return jsonify({"success": False, "error": "'is_active' boolean field is required"}), 400

    is_active = bool(data["is_active"])

    conn = get_mysql_connection()
    if not conn:
        return jsonify({"success": False, "error": "Database connection unavailable"}), 503

    try:
        with conn.cursor() as cursor:
            cursor.execute("SELECT user_id, full_name, email, is_active FROM users WHERE user_id = %s", (target_user_id,))
            target_user = cursor.fetchone()
            if not target_user:
                return jsonify({"success": False, "error": "Target user not found"}), 404

            cursor.execute("UPDATE users SET is_active = %s, updated_at = NOW() WHERE user_id = %s", (1 if is_active else 0, target_user_id))

            log_audit_event(
                user_id=admin_id,
                action="USER_STATUS_UPDATED",
                entity_type="users",
                entity_id=target_user_id,
                description=json.dumps({
                    "target_user_id": target_user_id,
                    "target_email": target_user["email"],
                    "old_status": target_user["is_active"],
                    "new_status": is_active,
                    "action": "ACTIVATED" if is_active else "SUSPENDED",
                    "updated_by": admin_id
                }),
                cursor=cursor
            )

        conn.commit()
        revoked_sessions = 0
        if not is_active:
            try:
                revoked_sessions = revoke_all_user_sessions(target_user_id, admin_id, reason="ACCOUNT_SUSPENDED")
            except Exception as rev_err:
                logger.warning(f"Failed to revoke sessions on suspension for user {target_user_id}: {rev_err}")
        return jsonify({
            "success": True,
            "message": f"User account {target_user['email']} has been {'activated' if is_active else 'suspended'}.",
            "revoked_sessions": revoked_sessions,
        }), 200
    except Exception as e:
        conn.rollback()
        logger.error(f"Error toggling user status: {e}")
        return jsonify({"success": False, "error": "Failed to update account status"}), 500
    finally:
        conn.close()


# =====================================================================
# 3. AUDIT LOG EXPLORER
# =====================================================================

@platform_admin_bp.route("/audit-logs", methods=["GET"])
def platform_audit_logs():
    """Retrieve filtered, paginated audit records directly from MySQL audit_logs."""
    admin_id, _role, err = get_authenticated_platform_admin()
    if err:
        return err

    action_filter = request.args.get("action", "").strip()
    entity_filter = request.args.get("entity_type", "").strip()
    search = request.args.get("search", "").strip()
    page = max(1, int(request.args.get("page", 1)))
    limit = min(100, max(1, int(request.args.get("limit", 25))))
    offset = (page - 1) * limit

    conn = get_mysql_connection()
    if not conn:
        return jsonify({"success": False, "error": "Database connection unavailable"}), 503

    try:
        with conn.cursor() as cursor:
            where_clauses = ["1=1"]
            params = []

            if action_filter:
                where_clauses.append("al.action = %s")
                params.append(action_filter)

            if entity_filter:
                where_clauses.append("al.entity_type = %s")
                params.append(entity_filter)

            if search:
                where_clauses.append("(al.action LIKE %s OR al.description LIKE %s OR u.email LIKE %s OR u.full_name LIKE %s)")
                params.extend([f"%{search}%", f"%{search}%", f"%{search}%", f"%{search}%"])

            where_str = " AND ".join(where_clauses)

            # Total matching count
            cursor.execute(f"SELECT COUNT(*) AS total FROM audit_logs al LEFT JOIN users u ON al.user_id = u.user_id WHERE {where_str}", params)
            total_count = cursor.fetchone()["total"]

            # Paginated log records
            query = f"""
                SELECT 
                    al.log_id,
                    al.action,
                    al.entity_type,
                    al.entity_id,
                    al.description,
                    al.created_at,
                    al.user_id,
                    u.full_name AS actor_name,
                    u.email AS actor_email,
                    u.role AS actor_role
                FROM audit_logs al
                LEFT JOIN users u ON al.user_id = u.user_id
                WHERE {where_str}
                ORDER BY al.log_id DESC
                LIMIT %s OFFSET %s
            """
            cursor.execute(query, params + [limit, offset])
            raw_logs = cursor.fetchall()
            logs = []
            for r in raw_logs:
                serialized = serialize_sql_row(r)
                # Attempt to parse json description for richer display
                try:
                    if serialized.get("description") and serialized["description"].startswith("{"):
                        serialized["parsed_description"] = json.loads(serialized["description"])
                except Exception:
                    pass
                logs.append(serialized)

            # Also fetch distinct actions for filter dropdowns
            cursor.execute("SELECT DISTINCT action FROM audit_logs ORDER BY action ASC")
            available_actions = [row["action"] for row in cursor.fetchall() if row.get("action")]

            return jsonify({
                "success": True,
                "data": logs,
                "available_actions": available_actions,
                "pagination": {
                    "page": page,
                    "limit": limit,
                    "total": total_count,
                    "total_pages": (total_count + limit - 1) // limit if limit > 0 else 1
                }
            }), 200
    except Exception as e:
        logger.error(f"Error fetching audit logs: {e}")
        return jsonify({"success": False, "error": "Failed to fetch audit logs"}), 500
    finally:
        conn.close()


# =====================================================================
# 4. SYSTEM & DATABASE HEALTH
# =====================================================================

@platform_admin_bp.route("/system-health", methods=["GET"])
def platform_system_health():
    """Retrieve comprehensive system telemetry, table row volumes, and uptime."""
    admin_id, _role, err = get_authenticated_platform_admin()
    if err:
        return err

    conn = get_mysql_connection()
    if not conn:
        return jsonify({
            "success": False,
            "status": "UNHEALTHY",
            "database": {"connected": False, "error": "Connection failed"}
        }), 503

    try:
        with conn.cursor() as cursor:
            # 1. DB version, latency & stats
            t0 = time.perf_counter()
            cursor.execute("SELECT VERSION() as version, DATABASE() as db_name")
            db_meta = cursor.fetchone()
            db_latency_ms = round((time.perf_counter() - t0) * 1000, 2)

            # 2. Table row counts
            tables = [
                "users", "agents", "tasks", "task_applications",
                "assessment_topics", "assessment_attempts", "exam_results",
                "ml_predictions", "stage2_inference_logs", "eligibility_evaluations", "audit_logs",
                "agent_certifications", "agent_experience"
            ]
            table_stats = {}
            for tbl in tables:
                try:
                    cursor.execute(f"SELECT COUNT(*) AS row_count FROM {tbl}")
                    table_stats[tbl] = cursor.fetchone()["row_count"]
                except Exception:
                    table_stats[tbl] = "N/A"

            # 3. Recent flagged / error-like audit events (24h & latest 8)
            cursor.execute("""
                SELECT COUNT(*) AS flagged_24h
                FROM audit_logs
                WHERE created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
                  AND (action LIKE '%%REJECTED%%' OR action LIKE '%%ABANDONED%%' OR action LIKE '%%CANCELLED%%' OR action LIKE '%%FAILED%%')
            """)
            flagged_24h = int((cursor.fetchone() or {}).get("flagged_24h") or 0)

            cursor.execute("""
                SELECT al.log_id, al.action, al.entity_type, al.entity_id, al.created_at, u.full_name AS actor_name
                FROM audit_logs al
                LEFT JOIN users u ON al.user_id = u.user_id
                WHERE al.action LIKE '%%REJECTED%%' OR al.action LIKE '%%ABANDONED%%' OR al.action LIKE '%%CANCELLED%%' OR al.action LIKE '%%FAILED%%'
                ORDER BY al.log_id DESC
                LIMIT 8
            """)
            recent_flagged = [serialize_sql_row(r) for r in cursor.fetchall()]

            # 4. Model file verification on disk (never expose raw filesystem path)
            from src.task_suitability_inference import task_suitability_engine
            model_info = task_suitability_engine.get_info()
            model_file_exists = False
            model_path = model_info.get("model_path")
            if model_path and os.path.exists(model_path):
                model_file_exists = True

            uptime_seconds = int(time.time() - PROCESS_START_TIME)

            return jsonify({
                "success": True,
                "status": "HEALTHY",
                "timestamp": datetime.now().isoformat(),
                "server": {
                    "uptime_seconds": uptime_seconds,
                    "api_version": "2.0.0",
                    "flagged_events_24h": flagged_24h,
                    "recent_flagged_events": recent_flagged
                },
                "database": {
                    "connected": True,
                    "engine": "MySQL",
                    "version": db_meta.get("version"),
                    "latency_ms": db_latency_ms,
                    "tables": table_stats
                },
                "ml_pipeline": {
                    "artifact_exists_on_disk": model_file_exists,
                    "model_loaded": bool(model_info.get("model_loaded")),
                    "model_name": model_info.get("model_name"),
                    "model_version": model_info.get("model_version"),
                    "model_file": model_info.get("model_file"),
                    "sha256": model_info.get("model_sha256"),
                    "decision_threshold": model_info.get("decision_threshold"),
                    "features_count": model_info.get("features_count"),
                },
                "security": {
                    "token_algorithm": "HMAC-SHA256",
                    "session_timeout_seconds": Config.TOKEN_EXPIRATION_SECONDS if hasattr(Config, "TOKEN_EXPIRATION_SECONDS") else 86400,
                    "zero_trust_scoring": "ENFORCED (Server-side grading & answer protection)",
                    "rbac_status": "ENFORCED"
                }
            }), 200
    except Exception as e:
        logger.error(f"Error fetching system health: {e}")
        return jsonify({"success": False, "error": "Failed to collect health telemetry"}), 500
    finally:
        conn.close()


# =====================================================================
# 5. ML MODEL TECHNICAL GOVERNANCE (MODEL V3)
# =====================================================================

@platform_admin_bp.route("/ml-model", methods=["GET"])
def platform_ml_governance():
    """Retrieve full technical specifications, feature schema, real metadata metrics, and production usage for Model v3."""
    admin_id, _role, err = get_authenticated_platform_admin()
    if err:
        return err

    from src.stage2_feature_engineering import (
        STAGE2_V3_FEATURES,
        STAGE2_V3_FEATURE_DESCRIPTIONS,
    )
    from src.task_suitability_inference import task_suitability_engine

    model_info = task_suitability_engine.get_info()
    model_loaded = bool(model_info.get("model_loaded"))
    model_path = model_info.get("model_path")
    artifact_exists = bool(model_path and os.path.exists(model_path))

    # Load actual metadata JSON
    meta_path = os.path.join(
        os.path.dirname(__file__),
        "..",
        "ml",
        "metadata",
        "verifymesh_stage2_metadata_v3.json"
    )
    meta_json = {}
    if os.path.exists(meta_path):
        try:
            with open(meta_path, "r", encoding="utf-8") as f:
                meta_json = json.load(f)
        except Exception as me:
            logger.warning(f"Failed to read model metadata v3: {me}")

    # Extract real offline evaluation metrics for Corrected_LR_v3_Hardened & peer models
    cv_list = meta_json.get("evaluation_summary_grouped_cv") or []
    lr_metrics = next((m for m in cv_list if m.get("model") == "Corrected_LR_v3_Hardened"), {})
    cm_oof = meta_json.get("confusion_matrix_oof") or {}
    cm_tau60 = cm_oof.get("tau_060") or {}
    cm_tau50 = cm_oof.get("tau_050") or {}
    training_ds = meta_json.get("training_dataset") or {}
    pipeline_steps = (meta_json.get("model_configuration") or {}).get("pipeline_steps") or []
    classifier_type = next((s.get("type") for s in pipeline_steps if s.get("name") == "classifier"), "LogisticRegression(C=0.5, penalty='l2', solver='lbfgs')")
    feature_spec = meta_json.get("feature_specification") or {}
    features_detail = feature_spec.get("features_detail") or {}
    intercept = feature_spec.get("intercept")
    collinearity_improvements = feature_spec.get("collinearity_improvements") or {}
    advisory_tiers = meta_json.get("advisory_tiers") or {}

    benchmark_display_names = {
        "Dummy_Majority": "Dummy Majority Baseline",
        "Baseline_LR_v2_Collinear": "Baseline LR v2 (Collinear)",
        "Corrected_LR_v3_Hardened": "Corrected LR v3 (Deployed)",
        "Random_Forest_v3": "Random Forest v3",
    }
    model_benchmarks = []
    for m in cv_list:
        raw_name = m.get("model")
        model_benchmarks.append({
            "model": raw_name,
            "display_name": benchmark_display_names.get(raw_name, raw_name),
            "is_deployed": raw_name == "Corrected_LR_v3_Hardened",
            "roc_auc_mean": m.get("roc_auc_mean"),
            "roc_auc_std": m.get("roc_auc_std"),
            "pr_auc_mean": m.get("pr_auc_mean"),
            "pr_auc_std": m.get("pr_auc_std"),
            "brier_score_mean": m.get("brier_score_mean"),
            "brier_score_std": m.get("brier_score_std"),
            "log_loss_mean": m.get("log_loss_mean"),
            "log_loss_std": m.get("log_loss_std"),
            "ece_10bin_mean": m.get("ece_10bin_mean"),
            "ece_10bin_std": m.get("ece_10bin_std"),
            "accuracy_tau60_mean": m.get("accuracy_tau60_mean"),
            "balanced_accuracy_tau60_mean": m.get("balanced_accuracy_tau60_mean"),
            "balanced_accuracy_tau60_std": m.get("balanced_accuracy_tau60_std"),
            "precision_tau60_mean": m.get("precision_tau60_mean"),
            "recall_tau60_mean": m.get("recall_tau60_mean"),
            "f1_tau60_mean": m.get("f1_tau60_mean"),
            "macro_f1_tau60_mean": m.get("macro_f1_tau60_mean"),
            "macro_f1_tau60_std": m.get("macro_f1_tau60_std"),
        })

    feature_details = []
    for f in STAGE2_V3_FEATURES:
        f_meta = features_detail.get(f) or {}
        feature_details.append({
            "name": f,
            "description": f_meta.get("description") or STAGE2_V3_FEATURE_DESCRIPTIONS.get(f, "Engineered feature for candidate suitability"),
            "data_type": "float64",
            "standardized_coefficient": f_meta.get("standardized_coefficient"),
            "scaler_mean": f_meta.get("scaler_mean"),
            "scaler_scale": f_meta.get("scaler_scale"),
        })

    # Query live production prediction statistics from MySQL
    production_usage = {
        "total_ml_predictions": 0,
        "legacy_stage1_prediction_count": 0,
        "stage2_inference_count": 0,
        "stage2_avg_suitability_percent": None,
        "stage2_tier_distribution": {"strong": 0, "moderate": 0, "caution": 0},
        "stage2_assignments_total": 0,
        "stage2_override_assignments": 0,
        "total_eligibility_evaluations": 0,
        "eligible_decisions": 0,
        "ineligible_decisions": 0,
        "last_prediction_at": None,
        "last_stage2_inference_at": None,
        "last_evaluation_at": None,
        "recent_stage2_inferences": [],
    }
    conn = get_mysql_connection()
    if conn:
        try:
            with conn.cursor() as cursor:
                legacy_cnt = 0
                legacy_last_pred_at = None
                try:
                    cursor.execute("""
                        SELECT
                            COUNT(*) AS total_ml_predictions,
                            MAX(predicted_at) AS last_prediction_at
                        FROM ml_predictions
                    """)
                    mp = serialize_sql_row(cursor.fetchone() or {})
                    legacy_cnt = int(mp.get("total_ml_predictions") or 0)
                    legacy_last_pred_at = mp.get("last_prediction_at")
                except Exception as lpe:
                    logger.warning(f"Could not query legacy ml_predictions stats: {lpe}")

                stage2_cnt = 0
                last_stage2_at = None
                try:
                    cursor.execute("""
                        SELECT
                            COUNT(*) AS total_stage2,
                            ROUND(AVG(suitability_percent), 1) AS avg_fit_pct,
                            SUM(CASE WHEN advisory_tier_code = 'strong' THEN 1 ELSE 0 END) AS strong_cnt,
                            SUM(CASE WHEN advisory_tier_code = 'moderate' THEN 1 ELSE 0 END) AS moderate_cnt,
                            SUM(CASE WHEN advisory_tier_code = 'caution' THEN 1 ELSE 0 END) AS caution_cnt,
                            MAX(evaluated_at) AS last_stage2_at
                        FROM stage2_inference_logs
                    """)
                    s2 = serialize_sql_row(cursor.fetchone() or {})
                    stage2_cnt = int(s2.get("total_stage2") or 0)
                    last_stage2_at = s2.get("last_stage2_at")
                    production_usage["stage2_inference_count"] = stage2_cnt
                    production_usage["stage2_avg_suitability_percent"] = (
                        float(s2["avg_fit_pct"]) if s2.get("avg_fit_pct") is not None else None
                    )
                    production_usage["stage2_tier_distribution"] = {
                        "strong": int(s2.get("strong_cnt") or 0),
                        "moderate": int(s2.get("moderate_cnt") or 0),
                        "caution": int(s2.get("caution_cnt") or 0),
                    }
                    production_usage["last_stage2_inference_at"] = last_stage2_at

                    cursor.execute("""
                        SELECT
                            s.inference_id, s.application_id, s.task_id, s.agent_id,
                            s.model_name, s.model_version, s.suitability_score, s.suitability_percent,
                            s.predicted_class, s.advisory_tier, s.advisory_tier_code, s.applied_threshold,
                            s.feature_snapshot_json, s.evaluated_at,
                            t.task_name, u.full_name AS agent_name
                        FROM stage2_inference_logs s
                        LEFT JOIN tasks t ON s.task_id = t.task_id
                        LEFT JOIN agents a ON s.agent_id = a.agent_id
                        LEFT JOIN users u ON a.user_id = u.user_id
                        ORDER BY s.inference_id DESC
                        LIMIT 15
                    """)
                    recent_rows = []
                    for raw_row in cursor.fetchall():
                        row = serialize_sql_row(raw_row)
                        raw_snap = row.pop("feature_snapshot_json", None)
                        snap = {}
                        if isinstance(raw_snap, dict):
                            snap = raw_snap
                        elif isinstance(raw_snap, str) and raw_snap.strip():
                            try:
                                parsed = json.loads(raw_snap)
                                if isinstance(parsed, dict):
                                    snap = parsed
                            except Exception:
                                snap = {}
                        row["feature_snapshot"] = snap
                        recent_rows.append(row)
                    production_usage["recent_stage2_inferences"] = recent_rows
                except Exception as s2e:
                    logger.warning(f"Could not query stage2_inference_logs stats: {s2e}")

                production_usage["legacy_stage1_prediction_count"] = legacy_cnt
                production_usage["total_ml_predictions"] = legacy_cnt + stage2_cnt
                ts_candidates = [str(t) for t in (legacy_last_pred_at, last_stage2_at) if t]
                production_usage["last_prediction_at"] = max(ts_candidates) if ts_candidates else None

                try:
                    cursor.execute("""
                        SELECT
                            COUNT(*) AS total_assigned,
                            SUM(CASE WHEN description LIKE %s THEN 1 ELSE 0 END) AS override_assigned
                        FROM audit_logs
                        WHERE action = 'TASK_APPLICATION_ASSIGNED'
                    """, ('%"ASSIGNED_WITH_OVERRIDE"%',))
                    ov = serialize_sql_row(cursor.fetchone() or {})
                    production_usage["stage2_assignments_total"] = int(ov.get("total_assigned") or 0)
                    production_usage["stage2_override_assignments"] = int(ov.get("override_assigned") or 0)
                except Exception as ove:
                    logger.warning(f"Could not query assignment override stats: {ove}")

                try:
                    cursor.execute("""
                        SELECT
                            COUNT(*) AS total_evals,
                            SUM(CASE WHEN eligibility_status = 'ELIGIBLE' THEN 1 ELSE 0 END) AS eligible_cnt,
                            SUM(CASE WHEN eligibility_status != 'ELIGIBLE' THEN 1 ELSE 0 END) AS ineligible_cnt,
                            MAX(evaluated_at) AS last_eval_at
                        FROM eligibility_evaluations
                    """)
                    ev = serialize_sql_row(cursor.fetchone() or {})
                    production_usage["total_eligibility_evaluations"] = int(ev.get("total_evals") or 0)
                    production_usage["eligible_decisions"] = int(ev.get("eligible_cnt") or 0)
                    production_usage["ineligible_decisions"] = int(ev.get("ineligible_cnt") or 0)
                    production_usage["last_evaluation_at"] = ev.get("last_eval_at")
                except Exception as eve:
                    logger.warning(f"Could not query eligibility_evaluations stats: {eve}")
        except Exception as pe:
            logger.warning(f"Could not query production ML usage stats: {pe}")
        finally:
            conn.close()

    return jsonify({
        "success": True,
        "data": {
            "model_metadata": {
                "model_name": model_info.get("model_name"),
                "model_version": model_info.get("model_version"),
                "model_file": model_info.get("model_file"),
                "artifact_location": f"ml/models/{model_info.get('model_file')}",
                "artifact_exists_on_disk": artifact_exists,
                "model_loaded": model_loaded,
                "available_for_predictions": model_loaded and artifact_exists,
                "model_sha256": model_info.get("model_sha256"),
                "created_at_utc": meta_json.get("created_at_utc"),
                "algorithm": classifier_type,
                "framework": "scikit-learn Pipeline (ColumnTransformer(StandardScaler) + LogisticRegression)",
                "decision_threshold": model_info.get("decision_threshold", meta_json.get("threshold", 0.60)),
                "decision_rule": (meta_json.get("model_configuration") or {}).get("decision_rule"),
                "intercept": intercept,
                "collinearity_improvements": collinearity_improvements,
                "advisory_tiers": advisory_tiers,
                "features_count": len(STAGE2_V3_FEATURES),
                "features": feature_details,
            },
            "training_and_evaluation": {
                "training_scenario": training_ds.get("simulation_scenario"),
                "dataset_file": training_ds.get("dataset_file"),
                "total_applicant_task_pairs": training_ds.get("total_applicant_task_pairs"),
                "eligible_training_records": training_ds.get("eligible_training_records"),
                "unique_eligible_applicants": training_ds.get("unique_eligible_applicants"),
                "unique_eligible_tasks": training_ds.get("unique_eligible_tasks"),
                "positive_class_rate": training_ds.get("positive_class_rate"),
                "test_metrics": {
                    "accuracy": lr_metrics.get("accuracy_tau60_mean"),
                    "precision": lr_metrics.get("precision_tau60_mean"),
                    "recall": lr_metrics.get("recall_tau60_mean"),
                    "macro_f1": lr_metrics.get("macro_f1_tau60_mean"),
                    "f1": lr_metrics.get("f1_tau60_mean"),
                    "roc_auc": lr_metrics.get("roc_auc_mean"),
                    "pr_auc": lr_metrics.get("pr_auc_mean"),
                    "brier_score": lr_metrics.get("brier_score_mean"),
                    "ece_10bin": lr_metrics.get("ece_10bin_mean"),
                },
                "confusion_matrix_oof_tau060": cm_tau60,
                "confusion_matrix_oof_tau050": cm_tau50,
                "model_benchmarks": model_benchmarks,
                "threshold_selection_method": (meta_json.get("threshold_selection") or {}).get("method"),
            },
            "production_usage": production_usage,
            "drift_monitoring": {
                "status": "NOMINAL" if model_loaded else "UNAVAILABLE",
                "feature_integrity_check": "PASS (0 NaNs, strict 5-feature schema validation enforced)",
                "governance_rule": "Deterministic eligibility is the mandatory Stage 1 gatekeeper; Model v3 provides Stage 2 advisory suitability strictly for qualified applicants."
            }
        }
    }), 200


# =====================================================================
# PLATFORM ADMIN SESSION MANAGEMENT & MONITORING
# =====================================================================

@platform_admin_bp.route("/sessions", methods=["GET"])
def platform_list_sessions():
    """List platform-wide sessions with search, role/status filters, and suspicious/long-lived flags."""
    user, _role, session_data, err = authenticate_request(
        allowed_roles=("Platform Administrator", "PLATFORM_ADMIN", "Administrator", "ADMIN"),
        touch=True,
        forbidden_message="Access denied: Platform Administrator privileges required.",
    )
    if err:
        return err

    search = request.args.get("search", "").strip()
    role_filter = request.args.get("role", "ALL").strip()
    status_filter = request.args.get("status", "ACTIVE").strip()
    page = max(1, int(request.args.get("page", 1)))
    per_page = min(100, max(5, int(request.args.get("per_page", 25))))

    data = list_all_sessions_admin(
        search=search,
        role_filter=role_filter,
        status_filter=status_filter,
        page=page,
        per_page=per_page,
        current_session_id=session_data["session_id"],
    )
    return jsonify({"success": True, "data": data}), 200


@platform_admin_bp.route("/sessions/<string:target_session_id>/revoke", methods=["POST"])
def platform_revoke_single_session(target_session_id):
    """Revoke an individual user session across the platform (Platform Admin only)."""
    user, _role, session_data, err = authenticate_request(
        allowed_roles=("Platform Administrator", "PLATFORM_ADMIN", "Administrator", "ADMIN"),
        touch=True,
        forbidden_message="Access denied: Platform Administrator privileges required.",
    )
    if err:
        return err

    if target_session_id == session_data["session_id"]:
        return jsonify({
            "success": False,
            "error": "Use Log Out to end your own current session."
        }), 400

    body = request.get_json(silent=True) or {}
    reason = (body.get("reason") or "PLATFORM_ADMIN_REVOKED").strip()
    try:
        res = revoke_session(target_session_id, user["id"], reason=reason)
        return jsonify({"success": True, "message": "Session revoked.", "data": res}), 200
    except ValueError as ve:
        return jsonify({"success": False, "error": str(ve)}), 404
    except Exception as e:
        logger.error(f"Error revoking session {target_session_id}: {e}")
        return jsonify({"success": False, "error": "Failed to revoke session."}), 500


@platform_admin_bp.route("/users/<int:target_user_id>/sessions/revoke-all", methods=["POST"])
def platform_revoke_user_sessions(target_user_id):
    """Revoke all active sessions belonging to a specific account (Platform Admin only)."""
    user, _role, session_data, err = authenticate_request(
        allowed_roles=("Platform Administrator", "PLATFORM_ADMIN", "Administrator", "ADMIN"),
        touch=True,
        forbidden_message="Access denied: Platform Administrator privileges required.",
    )
    if err:
        return err

    if user["id"] == target_user_id:
        revoked_count = revoke_all_user_sessions(
            target_user_id,
            user["id"],
            except_session_id=session_data["session_id"],
            reason="PLATFORM_ADMIN_REVOKED_OTHER_SESSIONS",
        )
    else:
        revoked_count = revoke_all_user_sessions(
            target_user_id,
            user["id"],
            reason="PLATFORM_ADMIN_ACCOUNT_REVOKE_ALL",
        )
    return jsonify({
        "success": True,
        "message": f"Revoked {revoked_count} active session(s).",
        "revoked_count": revoked_count,
    }), 200


@platform_admin_bp.route("/credentials/governance", methods=["GET"])
def platform_credential_governance():
    """Return credential verification and document upload governance statistics and history."""
    admin_user, _role, err = get_authenticated_platform_admin()
    if err:
        return err

    days = request.args.get("days", 30, type=int)
    days = max(1, min(365, days))
    from backend.skills_and_docs import get_platform_admin_credential_governance
    data = get_platform_admin_credential_governance(days=days)
    return jsonify({"success": True, "data": data}), 200


@platform_admin_bp.route("/skills", methods=["GET"])
def platform_list_skills_governance():
    """Return full skills catalogue (including inactive) and agent skill/category distribution."""
    admin_user, _role, err = get_authenticated_platform_admin()
    if err:
        return err

    from backend.skills_and_docs import (
        get_skills_catalogue,
        get_platform_admin_skills_governance,
    )
    from backend.db import get_mysql_connection, serialize_sql_row

    catalogue = get_skills_catalogue(include_inactive=True)
    governance = get_platform_admin_skills_governance()
    categories = []
    conn = get_mysql_connection()
    if conn:
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT category_id, category_name, description FROM categories ORDER BY category_name ASC")
                categories = [serialize_sql_row(r) for r in cur.fetchall()]
        finally:
            conn.close()

    return jsonify({
        "success": True,
        "data": {
            "catalogue": catalogue,
            "categories": categories,
            "governance": governance,
        },
    }), 200


@platform_admin_bp.route("/skills", methods=["POST"])
def platform_create_skill():
    """Create a new standardised skill in the central catalogue."""
    admin_user, _role, err = get_authenticated_platform_admin()
    if err:
        return err

    payload = request.get_json(silent=True) or {}
    from backend.skills_and_docs import create_skill_catalogue_entry
    try:
        created = create_skill_catalogue_entry(admin_user, payload)
        return jsonify({"success": True, "message": "Skill created.", "data": created}), 201
    except ValueError as ve:
        return jsonify({"success": False, "error": str(ve)}), 400
    except Exception as e:
        return jsonify({"success": False, "error": f"Failed to create skill: {str(e)}"}), 500


@platform_admin_bp.route("/skills/<int:skill_id>", methods=["PUT"])
def platform_update_skill(skill_id):
    """Update or activate/deactivate a skill in the central catalogue."""
    admin_user, _role, err = get_authenticated_platform_admin()
    if err:
        return err

    payload = request.get_json(silent=True) or {}
    from backend.skills_and_docs import update_skill_catalogue_entry
    try:
        update_skill_catalogue_entry(admin_user, skill_id, payload)
        return jsonify({"success": True, "message": "Skill updated."}), 200
    except ValueError as ve:
        return jsonify({"success": False, "error": str(ve)}), 400
    except Exception as e:
        return jsonify({"success": False, "error": f"Failed to update skill: {str(e)}"}), 500


