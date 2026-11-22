"""
VerifyMesh — Authoritative Server-Side Session Lifecycle & Role-Based Timeout Manager

Enforces role-specific inactivity timeouts, 8-hour absolute session lifetimes,
server-side session revocation, multi-device session tracking, and security audit logging.

Preserves VerifyMesh's three application roles:
  1. Platform Admin (15m inactivity, 2m warning, 8h absolute)
  2. Workforce Officer (20m inactivity, 2m warning, 8h absolute)
  3. Agent / Worker (30m inactivity, 2m warning, 8h absolute)
"""

import json
import logging
import uuid
from datetime import datetime, timedelta, timezone
from backend.config import Config
from backend.db import get_mysql_connection, normalize_role

logger = logging.getLogger("verifymesh.sessions")

# Optional injectable clock for deterministic security testing (returns naive UTC datetime)
_test_clock = None


def set_test_clock(clock_fn):
    """Set an injectable clock function returning a UTC datetime (used only in tests)."""
    global _test_clock
    _test_clock = clock_fn


def utc_now():
    """Return current UTC time as a naive datetime (matching MySQL DATETIME storage)."""
    if _test_clock is not None:
        dt = _test_clock()
        if dt.tzinfo is not None:
            return dt.astimezone(timezone.utc).replace(tzinfo=None)
        return dt
    return datetime.now(timezone.utc).replace(tzinfo=None)


def to_utc_iso(dt):
    """Serialize a naive UTC datetime or string to ISO-8601 UTC string with 'Z' suffix."""
    if dt is None:
        return None
    if isinstance(dt, str):
        return dt if dt.endswith("Z") else f"{dt.replace(' ', 'T')}Z"
    return f"{dt.isoformat()}Z"


def get_session_policy(role):
    """
    Resolve authoritative session timeout policy from the user's backend role.
    Never trusts frontend-supplied timeout values.
    """
    canonical = normalize_role(role or "")
    absolute_seconds = int(Config.SESSION_ABSOLUTE_LIFETIME_SECONDS)
    warning_lead_seconds = int(Config.SESSION_WARNING_LEAD_SECONDS)

    if canonical in ("Platform Administrator", "PLATFORM_ADMIN"):
        inactivity_seconds = int(Config.SESSION_INACTIVITY_TIMEOUT_PLATFORM_ADMIN)
        policy_role = "Platform Administrator"
    elif canonical in ("Workforce Officer", "WORKFORCE_OFFICER", "Administrator", "ADMIN"):
        inactivity_seconds = int(Config.SESSION_INACTIVITY_TIMEOUT_WORKFORCE_OFFICER)
        policy_role = "Workforce Officer"
    else:
        inactivity_seconds = int(Config.SESSION_INACTIVITY_TIMEOUT_AGENT)
        policy_role = "Agent"

    return {
        "policy_role": policy_role,
        "inactivity_timeout_seconds": inactivity_seconds,
        "warning_lead_seconds": warning_lead_seconds,
        "absolute_lifetime_seconds": absolute_seconds,
    }


def log_session_audit(user_id, action, session_id=None, details=None, cursor=None):
    """Record a session security event in audit_logs without ever logging secrets or raw tokens."""
    payload = dict(details or {})
    if session_id:
        payload["session_id"] = session_id
    desc_json = json.dumps(payload, default=str)

    if cursor is not None:
        try:
            cursor.execute(
                """
                INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                VALUES (%s, %s, 'user_sessions', NULL, %s, %s)
                """,
                (user_id, action, desc_json, utc_now()),
            )
        except Exception as e:
            logger.warning(f"Failed to write session audit log ({action}): {e}")
        return

    conn = get_mysql_connection()
    if not conn:
        return
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                VALUES (%s, %s, 'user_sessions', NULL, %s, %s)
                """,
                (user_id, action, desc_json, utc_now()),
            )
        conn.commit()
    except Exception as e:
        logger.warning(f"Failed to write session audit log ({action}): {e}")
    finally:
        conn.close()


def serialize_session_row(row, current_session_id=None, now=None):
    """Convert a user_sessions DB row into a safe JSON-serializable dict (never exposes tokens)."""
    if not row:
        return None
    now_dt = now or utc_now()
    policy = get_session_policy(row.get("role"))
    created_at = row.get("created_at")
    last_activity_at = row.get("last_activity_at")
    inactivity_expires_at = row.get("inactivity_expires_at")
    absolute_expires_at = row.get("absolute_expires_at")

    effective_expires_at = min(inactivity_expires_at, absolute_expires_at) if (inactivity_expires_at and absolute_expires_at) else (inactivity_expires_at or absolute_expires_at)
    remaining_inactivity = max(0, int((inactivity_expires_at - now_dt).total_seconds())) if inactivity_expires_at else 0
    remaining_absolute = max(0, int((absolute_expires_at - now_dt).total_seconds())) if absolute_expires_at else 0

    return {
        "session_id": row["session_id"],
        "user_id": row["user_id"],
        "role": row["role"],
        "policy_role": policy["policy_role"],
        "device_info": row.get("device_info") or "Unknown Device",
        "ip_address": row.get("ip_address") or "unknown",
        "status": row.get("status"),
        "is_current": bool(current_session_id and row["session_id"] == current_session_id),
        "created_at": to_utc_iso(created_at),
        "last_activity_at": to_utc_iso(last_activity_at),
        "inactivity_expires_at": to_utc_iso(inactivity_expires_at),
        "absolute_expires_at": to_utc_iso(absolute_expires_at),
        "effective_expires_at": to_utc_iso(effective_expires_at),
        "revoked_at": to_utc_iso(row.get("revoked_at")),
        "revoke_reason": row.get("revoke_reason"),
        "inactivity_timeout_seconds": policy["inactivity_timeout_seconds"],
        "warning_lead_seconds": policy["warning_lead_seconds"],
        "absolute_lifetime_seconds": policy["absolute_lifetime_seconds"],
        "remaining_inactivity_seconds": remaining_inactivity,
        "remaining_absolute_seconds": remaining_absolute,
        "server_time": to_utc_iso(now_dt),
    }


def create_session(user_id, role, device_info=None, ip_address=None, now=None):
    """Create a new server-side session record in MySQL and log SESSION_CREATED."""
    now_dt = now or utc_now()
    policy = get_session_policy(role)
    session_id = str(uuid.uuid4())
    inactivity_expires = now_dt + timedelta(seconds=policy["inactivity_timeout_seconds"])
    absolute_expires = now_dt + timedelta(seconds=policy["absolute_lifetime_seconds"])
    if inactivity_expires > absolute_expires:
        inactivity_expires = absolute_expires

    clean_device = (device_info or "Unknown Browser")[:255]
    clean_ip = (ip_address or "unknown")[:64]

    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database service unavailable while creating session.")
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO user_sessions (
                    session_id, user_id, role, device_info, ip_address,
                    created_at, last_activity_at, inactivity_expires_at, absolute_expires_at, status
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 'ACTIVE')
                """,
                (
                    session_id,
                    int(user_id),
                    str(role),
                    clean_device,
                    clean_ip,
                    now_dt,
                    now_dt,
                    inactivity_expires,
                    absolute_expires,
                ),
            )
            log_session_audit(
                int(user_id),
                "SESSION_CREATED",
                session_id=session_id,
                details={
                    "role": policy["policy_role"],
                    "ip_address": clean_ip,
                    "device_info": clean_device,
                    "inactivity_timeout_seconds": policy["inactivity_timeout_seconds"],
                    "absolute_lifetime_seconds": policy["absolute_lifetime_seconds"],
                },
                cursor=cur,
            )
        conn.commit()
        return {
            "session_id": session_id,
            "user_id": int(user_id),
            "role": str(role),
            "policy_role": policy["policy_role"],
            "device_info": clean_device,
            "ip_address": clean_ip,
            "status": "ACTIVE",
            "created_at": to_utc_iso(now_dt),
            "last_activity_at": to_utc_iso(now_dt),
            "inactivity_expires_at": to_utc_iso(inactivity_expires),
            "absolute_expires_at": to_utc_iso(absolute_expires),
            "effective_expires_at": to_utc_iso(min(inactivity_expires, absolute_expires)),
            "inactivity_timeout_seconds": policy["inactivity_timeout_seconds"],
            "warning_lead_seconds": policy["warning_lead_seconds"],
            "absolute_lifetime_seconds": policy["absolute_lifetime_seconds"],
            "server_time": to_utc_iso(now_dt),
        }
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def validate_and_touch_session(session_id, user_id, current_role=None, touch=True, force_touch=False, now=None):
    """
    Authoritatively validate a session against MySQL.
    Checks existence, ownership, revocation, inactivity expiration, and absolute expiration.
    If valid and touch=True (and not a background poll), slides inactivity_expires_at (capped at absolute_expires_at).
    Returns (session_dict, None) on success or (None, (error_message, reason_code)) on failure.
    """
    if not session_id:
        return None, ("Session identifier missing.", "MISSING_SESSION")

    now_dt = now or utc_now()
    conn = get_mysql_connection()
    if not conn:
        return None, ("Database service unavailable.", "DB_UNAVAILABLE")

    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT session_id, user_id, role, device_info, ip_address,
                       created_at, last_activity_at, inactivity_expires_at,
                       absolute_expires_at, revoked_at, revoked_by, revoke_reason, status
                FROM user_sessions
                WHERE session_id = %s
                FOR UPDATE
                """,
                (session_id,),
            )
            row = cur.fetchone()
            if not row or int(row["user_id"]) != int(user_id):
                return None, ("Session not found or does not belong to user.", "SESSION_NOT_FOUND")

            if row["status"] == "REVOKED":
                log_session_audit(
                    int(user_id),
                    "SESSION_REJECTED_REVOKED",
                    session_id=session_id,
                    details={"reason": row.get("revoke_reason") or "Session revoked"},
                    cursor=cur,
                )
                conn.commit()
                return None, ("Session has been revoked. Please sign in again.", "SESSION_REVOKED")

            if row["status"] == "EXPIRED":
                return None, ("Your session has expired. Please sign in again.", "SESSION_EXPIRED")

            # Check absolute expiration first (independent of activity)
            if row["absolute_expires_at"] and now_dt >= row["absolute_expires_at"]:
                cur.execute(
                    "UPDATE user_sessions SET status = 'EXPIRED', revoke_reason = 'ABSOLUTE_LIFETIME_REACHED' WHERE session_id = %s",
                    (session_id,),
                )
                log_session_audit(
                    int(user_id),
                    "SESSION_EXPIRED_ABSOLUTE",
                    session_id=session_id,
                    details={"absolute_expires_at": to_utc_iso(row["absolute_expires_at"])},
                    cursor=cur,
                )
                conn.commit()
                return None, ("Your 8-hour maximum session lifetime has expired. Please sign in again.", "SESSION_EXPIRED_ABSOLUTE")

            # Check inactivity expiration
            if row["inactivity_expires_at"] and now_dt >= row["inactivity_expires_at"]:
                cur.execute(
                    "UPDATE user_sessions SET status = 'EXPIRED', revoke_reason = 'INACTIVITY_TIMEOUT' WHERE session_id = %s",
                    (session_id,),
                )
                log_session_audit(
                    int(user_id),
                    "SESSION_EXPIRED_INACTIVITY",
                    session_id=session_id,
                    details={"inactivity_expires_at": to_utc_iso(row["inactivity_expires_at"])},
                    cursor=cur,
                )
                conn.commit()
                return None, ("Your session expired due to inactivity. Please sign in again.", "SESSION_EXPIRED_INACTIVITY")

            # Session is ACTIVE and valid. Optionally slide inactivity window on meaningful activity.
            effective_role = current_role or row["role"]
            policy = get_session_policy(effective_role)
            if touch:
                elapsed_since_last = (now_dt - row["last_activity_at"]).total_seconds() if row.get("last_activity_at") else 999
                if force_touch or elapsed_since_last >= 15:
                    new_inactivity_exp = min(
                        now_dt + timedelta(seconds=policy["inactivity_timeout_seconds"]),
                        row["absolute_expires_at"],
                    )
                    cur.execute(
                        """
                        UPDATE user_sessions
                        SET last_activity_at = %s,
                            inactivity_expires_at = %s,
                            role = %s
                        WHERE session_id = %s
                        """,
                        (now_dt, new_inactivity_exp, str(effective_role), session_id),
                    )
                    row["last_activity_at"] = now_dt
                    row["inactivity_expires_at"] = new_inactivity_exp
                    row["role"] = str(effective_role)

            conn.commit()
            return serialize_session_row(row, current_session_id=session_id, now=now_dt), None
    except Exception as e:
        conn.rollback()
        logger.error(f"Session validation error for {session_id}: {e}")
        return None, ("Session validation failed.", "SESSION_ERROR")
    finally:
        conn.close()


def renew_session(session_id, user_id, current_role=None, now=None):
    """
    Explicitly renew an active session's inactivity window ('Stay Logged In').
    Rejects already-expired or revoked sessions and never extends absolute_expires_at.
    """
    now_dt = now or utc_now()
    session_data, err = validate_and_touch_session(
        session_id, user_id, current_role=current_role, touch=True, force_touch=True, now=now_dt
    )
    if err:
        return None, err

    log_session_audit(
        int(user_id),
        "SESSION_RENEWED",
        session_id=session_id,
        details={
            "inactivity_expires_at": session_data["inactivity_expires_at"],
            "absolute_expires_at": session_data["absolute_expires_at"],
        },
    )
    return session_data, None


def revoke_session(session_id, actor_user_id, reason="MANUAL_REVOCATION", now=None):
    """Revoke a specific session by ID and log the revocation."""
    now_dt = now or utc_now()
    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable.")
    try:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT session_id, user_id, status FROM user_sessions WHERE session_id = %s FOR UPDATE",
                (session_id,),
            )
            row = cur.fetchone()
            if not row:
                raise ValueError("Session not found.")
            if row["status"] != "ACTIVE":
                return {"session_id": session_id, "user_id": row["user_id"], "status": row["status"]}

            cur.execute(
                """
                UPDATE user_sessions
                SET status = 'REVOKED',
                    revoked_at = %s,
                    revoked_by = %s,
                    revoke_reason = %s
                WHERE session_id = %s
                """,
                (now_dt, actor_user_id, reason[:255], session_id),
            )
            action = "SESSION_LOGOUT" if reason == "USER_LOGOUT" else "SESSION_REVOKED"
            log_session_audit(
                actor_user_id,
                action,
                session_id=session_id,
                details={"target_user_id": row["user_id"], "reason": reason},
                cursor=cur,
            )
        conn.commit()
        return {"session_id": session_id, "user_id": row["user_id"], "status": "REVOKED", "reason": reason}
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def revoke_all_user_sessions(target_user_id, actor_user_id, except_session_id=None, reason="ACCOUNT_SESSION_REVOCATION", now=None):
    """Revoke all active sessions for a user (optionally keeping current session)."""
    now_dt = now or utc_now()
    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable.")
    try:
        with conn.cursor() as cur:
            if except_session_id:
                cur.execute(
                    """
                    UPDATE user_sessions
                    SET status = 'REVOKED', revoked_at = %s, revoked_by = %s, revoke_reason = %s
                    WHERE user_id = %s AND status = 'ACTIVE' AND session_id != %s
                    """,
                    (now_dt, actor_user_id, reason[:255], int(target_user_id), except_session_id),
                )
            else:
                cur.execute(
                    """
                    UPDATE user_sessions
                    SET status = 'REVOKED', revoked_at = %s, revoked_by = %s, revoke_reason = %s
                    WHERE user_id = %s AND status = 'ACTIVE'
                    """,
                    (now_dt, actor_user_id, reason[:255], int(target_user_id)),
                )
            revoked_count = cur.rowcount
            log_session_audit(
                actor_user_id,
                "USER_ALL_SESSIONS_REVOKED",
                session_id=except_session_id,
                details={
                    "target_user_id": int(target_user_id),
                    "revoked_count": revoked_count,
                    "kept_current_session": bool(except_session_id),
                    "reason": reason,
                },
                cursor=cur,
            )
        conn.commit()
        return revoked_count
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def list_user_sessions(user_id, current_session_id=None, now=None):
    """List recent/active sessions for a user (user-level session management)."""
    now_dt = now or utc_now()
    conn = get_mysql_connection()
    if not conn:
        return []
    try:
        with conn.cursor() as cur:
            # Expire stale sessions for this user before listing
            cur.execute(
                """
                UPDATE user_sessions
                SET status = 'EXPIRED',
                    revoke_reason = CASE
                        WHEN absolute_expires_at <= %s THEN 'ABSOLUTE_LIFETIME_REACHED'
                        ELSE 'INACTIVITY_TIMEOUT'
                    END
                WHERE user_id = %s AND status = 'ACTIVE'
                  AND (inactivity_expires_at <= %s OR absolute_expires_at <= %s)
                """,
                (now_dt, int(user_id), now_dt, now_dt),
            )
            conn.commit()

            cur.execute(
                """
                SELECT session_id, user_id, role, device_info, ip_address,
                       created_at, last_activity_at, inactivity_expires_at,
                       absolute_expires_at, revoked_at, revoked_by, revoke_reason, status
                FROM user_sessions
                WHERE user_id = %s
                ORDER BY (status = 'ACTIVE') DESC, last_activity_at DESC
                LIMIT 50
                """,
                (int(user_id),),
            )
            rows = cur.fetchall()
            return [serialize_session_row(r, current_session_id=current_session_id, now=now_dt) for r in rows]
    finally:
        conn.close()


def list_all_sessions_admin(search=None, role_filter=None, status_filter="ACTIVE", page=1, per_page=25, current_session_id=None, now=None):
    """Platform Admin-only session listing across all users with search, filters, and pagination."""
    now_dt = now or utc_now()
    conn = get_mysql_connection()
    if not conn:
        return {"sessions": [], "total": 0, "summary": {}}
    try:
        with conn.cursor() as cur:
            # Sweep expired sessions before querying
            cur.execute(
                """
                UPDATE user_sessions
                SET status = 'EXPIRED',
                    revoke_reason = CASE
                        WHEN absolute_expires_at <= %s THEN 'ABSOLUTE_LIFETIME_REACHED'
                        ELSE 'INACTIVITY_TIMEOUT'
                    END
                WHERE status = 'ACTIVE'
                  AND (inactivity_expires_at <= %s OR absolute_expires_at <= %s)
                """,
                (now_dt, now_dt, now_dt),
            )
            conn.commit()

            cur.execute("""
                SELECT
                    SUM(CASE WHEN status = 'ACTIVE' THEN 1 ELSE 0 END) AS active_count,
                    SUM(CASE WHEN status = 'EXPIRED' THEN 1 ELSE 0 END) AS expired_count,
                    SUM(CASE WHEN status = 'REVOKED' THEN 1 ELSE 0 END) AS revoked_count,
                    SUM(CASE WHEN status = 'ACTIVE' AND TIMESTAMPDIFF(HOUR, created_at, %s) >= 6 THEN 1 ELSE 0 END) AS long_lived_count
                FROM user_sessions
            """, (now_dt,))
            summary = cur.fetchone() or {}

            where_clauses = ["1=1"]
            params = []
            if status_filter and status_filter.upper() != "ALL":
                where_clauses.append("s.status = %s")
                params.append(status_filter.upper())
            if role_filter and role_filter.upper() != "ALL":
                where_clauses.append("UPPER(s.role) = %s")
                params.append(role_filter.upper())
            if search and search.strip():
                like = f"%{search.strip()}%"
                where_clauses.append("(u.full_name LIKE %s OR u.email LIKE %s OR s.ip_address LIKE %s OR s.device_info LIKE %s)")
                params.extend([like, like, like, like])

            where_sql = " AND ".join(where_clauses)
            cur.execute(
                f"SELECT COUNT(*) AS cnt FROM user_sessions s JOIN users u ON s.user_id = u.user_id WHERE {where_sql}",
                tuple(params),
            )
            total = int((cur.fetchone() or {}).get("cnt") or 0)

            offset = max(0, (int(page) - 1) * int(per_page))
            cur.execute(
                f"""
                SELECT s.session_id, s.user_id, s.role, s.device_info, s.ip_address,
                       s.created_at, s.last_activity_at, s.inactivity_expires_at,
                       s.absolute_expires_at, s.revoked_at, s.revoked_by, s.revoke_reason, s.status,
                       u.full_name, u.email, u.is_active AS user_is_active
                FROM user_sessions s
                JOIN users u ON s.user_id = u.user_id
                WHERE {where_sql}
                ORDER BY (s.status = 'ACTIVE') DESC, s.last_activity_at DESC
                LIMIT %s OFFSET %s
                """,
                tuple(params) + (int(per_page), offset),
            )
            rows = cur.fetchall()
            sessions = []
            for r in rows:
                item = serialize_session_row(r, current_session_id=current_session_id, now=now_dt)
                item["full_name"] = r.get("full_name")
                item["email"] = r.get("email")
                item["user_is_active"] = bool(r.get("user_is_active", 1))
                age_hours = round((now_dt - r["created_at"]).total_seconds() / 3600.0, 2) if r.get("created_at") else 0.0
                item["session_age_hours"] = age_hours
                item["is_long_lived"] = bool(r.get("status") == "ACTIVE" and age_hours >= 6.0)
                sessions.append(item)

            return {
                "sessions": sessions,
                "total": total,
                "page": int(page),
                "per_page": int(per_page),
                "summary": {
                    "active": int(summary.get("active_count") or 0),
                    "expired": int(summary.get("expired_count") or 0),
                    "revoked": int(summary.get("revoked_count") or 0),
                    "long_lived": int(summary.get("long_lived_count") or 0),
                },
            }
    finally:
        conn.close()
