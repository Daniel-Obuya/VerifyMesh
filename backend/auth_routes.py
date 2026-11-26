import base64
import hmac
import hashlib
import json
import time
import logging
import threading
import re
from flask import Blueprint, request, jsonify
from backend.config import Config
from backend.db import (
    verify_credentials, find_user_by_id, find_user_by_credential, check_mysql_status,
    create_agent_user, normalize_role, find_or_create_google_user,
    store_otp, verify_otp, PENDING_SIGNUPS, get_mysql_connection
)
from backend.session_manager import (
    create_session,
    validate_and_touch_session,
    renew_session,
    revoke_session,
    revoke_all_user_sessions,
    list_user_sessions,
    log_session_audit,
    utc_now,
)
from backend.email_service import generate_otp, send_verification_email, send_password_reset_email
from werkzeug.security import generate_password_hash, check_password_hash
from google.oauth2 import id_token
from google.auth.transport import requests as google_requests

logger = logging.getLogger("verifymesh.auth")

EMAIL_REGEX = re.compile(r"^[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+$")

auth_bp = Blueprint('auth', __name__, url_prefix='/api/auth')


class InMemoryRateLimiter:
    """Thread-safe rate and attempt limiter for authentication endpoints."""
    def __init__(self):
        self._lock = threading.Lock()
        self._attempts = {}

    def is_allowed(self, key, max_attempts, window_seconds):
        now = time.time()
        with self._lock:
            timestamps = self._attempts.get(key, [])
            timestamps = [t for t in timestamps if now - t < window_seconds]
            self._attempts[key] = timestamps
            if len(timestamps) >= max_attempts:
                retry_after = max(1, int(window_seconds - (now - timestamps[0])))
                return False, retry_after
            return True, 0

    def record_attempt(self, key):
        now = time.time()
        with self._lock:
            if key not in self._attempts:
                self._attempts[key] = []
            self._attempts[key].append(now)

    def reset(self, key):
        with self._lock:
            self._attempts.pop(key, None)


limiter = InMemoryRateLimiter()


def generate_auth_token(user_id, role, remember_me=False, session_id=None):
    """
    Generate an HMAC-SHA256 signed auth token bound to an authoritative server-side session.
    Token lifetime is capped at SESSION_ABSOLUTE_LIFETIME_SECONDS (8 hours) for all roles.
    Fails safely if SECRET_KEY is not configured.
    """
    if not Config.SECRET_KEY:
        raise RuntimeError("CRITICAL ERROR: SECRET_KEY is not configured.")

    if not session_id:
        session_obj = create_session(user_id, role, device_info="API Token", ip_address="internal")
        session_id = session_obj["session_id"]

    duration = int(Config.SESSION_ABSOLUTE_LIFETIME_SECONDS)
    payload = {
        "uid": int(user_id),
        "role": str(role),
        "sid": str(session_id),
        "exp": int(time.time()) + duration
    }
    encoded_payload = base64.urlsafe_b64encode(json.dumps(payload).encode('utf-8')).decode('utf-8')
    signature = hmac.new(
        Config.SECRET_KEY.encode('utf-8'),
        encoded_payload.encode('utf-8'),
        hashlib.sha256
    ).hexdigest()
    return f"{encoded_payload}.{signature}"


def extract_bearer_token():
    auth_header = request.headers.get('Authorization', '')
    if not auth_header.startswith('Bearer '):
        return None
    return auth_header[len('Bearer '):].strip() or None


def authenticate_request(allowed_roles=None, touch=True, forbidden_message=None):
    """
    Centralized server-side authentication & session enforcement for all protected routes.
    Validates:
      1. Access-token signature & expiration
      2. Active user account in MySQL
      3. Server-side session existence, revocation, inactivity expiry, and 8h absolute expiry
      4. Role-based authorization (if allowed_roles provided)
    Respects 'X-Background-Poll: true' header by setting touch=False so background polling
    never resets inactivity timers.
    Returns (user, canonical_role, session_data, None) or (None, None, None, (response, status_code)).
    """
    token = extract_bearer_token()
    if not token:
        return None, None, None, (jsonify({"success": False, "error": "Authorization token required."}), 401)

    payload = decode_auth_token(token)
    if not payload:
        return None, None, None, (jsonify({"success": False, "error": "Invalid or expired token.", "code": "TOKEN_INVALID"}), 401)

    user_id = payload.get("uid")
    session_id = payload.get("sid")
    if not user_id or not session_id:
        return None, None, None, (jsonify({"success": False, "error": "Malformed token: missing user or session identifier.", "code": "TOKEN_MALFORMED"}), 401)

    user, db_err = find_user_by_id(user_id)
    if db_err:
        return None, None, None, (jsonify({"success": False, "error": "Database service is currently unavailable."}), 503)
    if not user:
        return None, None, None, (jsonify({"success": False, "error": "User account no longer exists or session is invalid.", "code": "USER_NOT_FOUND"}), 401)

    if not user.get("is_active", True):
        return None, None, None, (jsonify({"success": False, "error": "Account is inactive or suspended. Please contact your administrator.", "code": "ACCOUNT_SUSPENDED"}), 403)

    is_background_poll = str(request.headers.get("X-Background-Poll", "")).lower() in ("1", "true", "yes")
    should_touch = bool(touch and not is_background_poll)

    session_data, sess_err = validate_and_touch_session(
        session_id,
        user_id,
        current_role=user.get("role"),
        touch=should_touch,
    )
    if sess_err:
        err_msg, err_code = sess_err
        return None, None, None, (jsonify({"success": False, "error": err_msg, "code": err_code}), 401)

    canonical_role = normalize_role(user.get("role", ""))
    if allowed_roles is not None and canonical_role not in allowed_roles:
        return None, None, None, (jsonify({"success": False, "error": forbidden_message or "Access denied: insufficient role privileges."}), 403)

    return user, canonical_role, session_data, None


def decode_auth_token(token):
    """
    Verify and decode an HMAC-SHA256 signed auth token.
    Strictly rejects invalid signatures, expired tokens, and malformed payloads.
    """
    if not token or not isinstance(token, str):
        return None
    if not Config.SECRET_KEY:
        return None

    try:
        parts = token.split('.')
        if len(parts) != 2:
            return None
        encoded_payload, signature = parts

        expected_sig = hmac.new(
            Config.SECRET_KEY.encode('utf-8'),
            encoded_payload.encode('utf-8'),
            hashlib.sha256
        ).hexdigest()

        if not hmac.compare_digest(signature, expected_sig):
            return None

        # Add base64 padding if needed
        rem = len(encoded_payload) % 4
        padded = encoded_payload + ('=' * ((4 - rem) % 4))
        raw_json = base64.urlsafe_b64decode(padded.encode('utf-8')).decode('utf-8')
        payload = json.loads(raw_json)

        if not isinstance(payload, dict):
            return None

        uid = payload.get("uid")
        exp = payload.get("exp")
        role = payload.get("role")

        if uid is None or exp is None or role is None:
            return None
        if not isinstance(exp, (int, float)) or exp <= time.time():
            return None

        payload["uid"] = int(uid)
        return payload
    except Exception:
        return None


@auth_bp.route('/register', methods=['POST'])
def register():
    data = request.get_json(silent=True) or {}

    full_name = data.get('full_name', '').strip()
    email = data.get('email', '').strip().lower()
    phone = re.sub(r'[\s\-\(\)]', '', data.get('phone', '').strip())
    password = data.get('password', '')
    confirm_password = data.get('confirm_password', '')

    if not full_name:
        return jsonify({"success": False, "error": "Full name is required."}), 400
    if not email or not EMAIL_REGEX.match(email):
        return jsonify({"success": False, "error": "Please enter a valid email address."}), 400
    if not phone:
        return jsonify({"success": False, "error": "Phone number is required."}), 400
    if not password or len(password) < 8:
        return jsonify({"success": False, "error": "Password must be at least 8 characters."}), 400
    if password != confirm_password:
        return jsonify({"success": False, "error": "Passwords do not match."}), 400

    existing_user, lookup_err = find_user_by_credential(email)
    if lookup_err:
        return jsonify({
            "success": False,
            "error": "Database service is temporarily unavailable. Please try again later."
        }), 503

    if existing_user:
        auth_provider = (existing_user.get("auth_provider") or "LOCAL").upper()
        if auth_provider == "GOOGLE":
            return jsonify({
                "success": False,
                "code": "EMAIL_EXISTS",
                "error": "An account with this email already exists via Google Sign-In. Please sign in with Google or use Forgot Password to set a password."
            }), 409
        return jsonify({
            "success": False,
            "code": "EMAIL_EXISTS",
            "error": "An account with this email already exists. Please sign in instead."
        }), 409

    password_hash = generate_password_hash(password)
    PENDING_SIGNUPS[email] = {
        "full_name": full_name,
        "email": email,
        "phone": phone,
        "password_hash": password_hash,
        "created_at": time.time()
    }

    code = generate_otp()
    if not store_otp(email, code):
        PENDING_SIGNUPS.pop(email, None)
        return jsonify({
            "success": False,
            "error": "Database service is temporarily unavailable. Please try again later."
        }), 503

    try:
        send_verification_email(email, full_name, code)
    except Exception as e:
        PENDING_SIGNUPS.pop(email, None)
        logger.error(f"Failed to send verification email: {type(e).__name__}")
        return jsonify({
            "success": False,
            "error": "Failed to send verification email. Please verify your connection or try again."
        }), 500

    return jsonify({
        "success": True,
        "requires_verification": True,
        "email": email,
        "message": "A 6-digit verification code has been sent to your email address."
    }), 200


@auth_bp.route('/verify-email', methods=['POST'])
def verify_email():
    """Verify the OTP code and create the user account."""
    data = request.get_json(silent=True) or {}
    email = data.get('email', '').strip().lower()
    code = data.get('code', '').strip()

    if not email or not code:
        return jsonify({"success": False, "error": "Email and verification code are required."}), 400

    # Rate limiting: max 5 verification attempts per 10 minutes per email
    rate_key = f"verify:{email}"
    allowed, retry_after = limiter.is_allowed(rate_key, max_attempts=5, window_seconds=600)
    if not allowed:
        resp = jsonify({
            "success": False,
            "error": f"Too many verification attempts. Please wait {retry_after} seconds before trying again."
        })
        resp.headers["Retry-After"] = str(retry_after)
        return resp, 429

    limiter.record_attempt(rate_key)

    if not verify_otp(email, code):
        return jsonify({"success": False, "error": "Invalid or expired code. Please try again."}), 400

    # Reset limiter on successful OTP match
    limiter.reset(rate_key)

    pending = PENDING_SIGNUPS.get(email)
    if not pending:
        return jsonify({"success": False, "error": "No pending signup found for this email. Please register again."}), 400

    success, error = create_agent_user(
        pending["full_name"],
        pending["email"],
        pending["phone"],
        pending["password_hash"]
    )

    PENDING_SIGNUPS.pop(email, None)

    if not success:
        status_code = 409 if (error and "already exists" in error.lower()) else 400
        return jsonify({"success": False, "error": error}), status_code

    return jsonify({
        "success": True,
        "message": "Email verified successfully. You can now sign in."
    }), 201


@auth_bp.route('/resend-otp', methods=['POST'])
def resend_otp():
    """Resend a fresh OTP code to the user's email with rate limiting."""
    data = request.get_json(silent=True) or {}
    email = data.get('email', '').strip().lower()

    if not email:
        return jsonify({"success": False, "error": "Email is required."}), 400

    # Rate limit: max 3 resend attempts per 10 minutes
    rate_key = f"resend:{email}"
    allowed, retry_after = limiter.is_allowed(rate_key, max_attempts=3, window_seconds=600)
    if not allowed:
        resp = jsonify({
            "success": False,
            "error": f"Please wait {retry_after} seconds before requesting another verification code."
        })
        resp.headers["Retry-After"] = str(retry_after)
        return resp, 429

    limiter.record_attempt(rate_key)

    pending = PENDING_SIGNUPS.get(email)
    if not pending:
        return jsonify({"success": False, "error": "No pending signup found. Please register again."}), 400

    code = generate_otp()
    if not store_otp(email, code):
        return jsonify({
            "success": False,
            "error": "Database service is temporarily unavailable. Please try again later."
        }), 503

    try:
        send_verification_email(email, pending["full_name"], code)
    except Exception as e:
        logger.error(f"Failed to resend email: {type(e).__name__}")
        return jsonify({"success": False, "error": "Failed to resend verification email."}), 500

    return jsonify({"success": True, "message": "A new verification code has been sent to your email."}), 200


@auth_bp.route('/login', methods=['POST'])
def login():
    """Handle user login request with attempt rate limiting."""
    data = request.get_json(silent=True) or {}
    
    identifier = data.get('email') or data.get('identifier') or data.get('username')
    password = data.get('password')
    remember_me = bool(data.get('rememberMe', False))

    if not identifier or not str(identifier).strip():
        return jsonify({"success": False, "error": "Email or Username is required."}), 400

    if not password or not str(password).strip():
        return jsonify({"success": False, "error": "Password is required."}), 400

    clean_id = str(identifier).strip().lower()
    client_ip = request.headers.get('X-Forwarded-For', request.remote_addr or 'unknown').split(',')[0].strip()
    rate_key = f"login:{clean_id}:{client_ip}"

    # Rate limit: max 5 failed attempts per 15 minutes (900 seconds)
    allowed, retry_after = limiter.is_allowed(rate_key, max_attempts=5, window_seconds=900)
    if not allowed:
        logger.warning(f"Login rate limit exceeded for identifier {clean_id} from IP {client_ip}")
        resp = jsonify({
            "success": False,
            "error": f"Too many failed login attempts. Please wait {retry_after} seconds before trying again."
        })
        resp.headers["Retry-After"] = str(retry_after)
        return resp, 429

    user, error = verify_credentials(clean_id, password)
    if error:
        limiter.record_attempt(rate_key)
        log_session_audit(
            None,
            "AUTH_LOGIN_FAILED",
            details={"identifier": clean_id, "ip_address": client_ip, "reason": error},
        )
        if "unavailable" in error.lower():
            return jsonify({"success": False, "error": error}), 503
        return jsonify({"success": False, "error": error}), 401

    # Successful login: reset failed login attempts and update last_login_at
    limiter.reset(rate_key)
    try:
        conn = get_mysql_connection()
        if conn:
            with conn.cursor() as cur:
                cur.execute("UPDATE users SET last_login_at = NOW() WHERE user_id = %s", (user["id"],))
            conn.commit()
            conn.close()
    except Exception:
        pass

    device_info = (request.headers.get("User-Agent") or "Unknown Browser")[:255]
    session_data = create_session(
        user["id"],
        user["role"],
        device_info=device_info,
        ip_address=client_ip,
    )
    log_session_audit(
        user["id"],
        "AUTH_LOGIN_SUCCESS",
        session_id=session_data["session_id"],
        details={"role": session_data["policy_role"], "ip_address": client_ip},
    )
    token = generate_auth_token(user["id"], user["role"], remember_me=remember_me, session_id=session_data["session_id"])

    return jsonify({
        "success": True,
        "message": "Authentication successful",
        "token": token,
        "user": user,
        "session": session_data
    }), 200


@auth_bp.route('/me', methods=['GET'])
def get_current_user():
    """Verify auth token, server-side session, active account status, and role from MySQL."""
    user, canonical_role, session_data, err = authenticate_request(touch=False)
    if err:
        return err

    return jsonify({
        "success": True,
        "user": {
            "id": user["id"],
            "email": user["email"],
            "username": user["username"],
            "fullName": user.get("full_name") or user.get("fullName"),
            "role": canonical_role,
            "assessment": user.get("assessment", None),
            "competency_level": user.get("competency_level", None),
            "confidence": user.get("confidence", None),
            "dashboardUrl": (
                "/platform-admin/dashboard" if canonical_role in ("Platform Administrator", "PLATFORM_ADMIN")
                else "/workforce/dashboard" if canonical_role in ("Administrator", "Workforce Officer", "ADMIN", "WORKFORCE_OFFICER")
                else "/dashboard"
            )
        },
        "session": session_data
    }), 200


@auth_bp.route('/forgot-password', methods=['POST'])
def forgot_password():
    """Send a time-limited 6-digit password reset OTP email without user enumeration."""
    data = request.get_json(silent=True) or {}
    email = data.get('email', '').strip().lower()

    if not email or not EMAIL_REGEX.match(email):
        return jsonify({
            "success": False,
            "error": "Please enter a valid registered email address."
        }), 400

    rate_key = f"forgot:{email}"
    allowed, retry_after = limiter.is_allowed(rate_key, max_attempts=3, window_seconds=600)
    if not allowed:
        resp = jsonify({
            "success": False,
            "error": f"Too many reset requests. Please wait {retry_after} seconds before trying again."
        })
        resp.headers["Retry-After"] = str(retry_after)
        return resp, 429

    limiter.record_attempt(rate_key)

    user, db_err = find_user_by_credential(email)
    if db_err in ("DB_UNAVAILABLE", "DB_ERROR"):
        return jsonify({"success": False, "error": "Service temporarily unavailable. Please try again later."}), 503

    if user and user.get("is_active", True):
        code = generate_otp()
        if not store_otp(user["email"], code):
            return jsonify({"success": False, "error": "Database service is temporarily unavailable."}), 503
        try:
            send_password_reset_email(user["email"], user.get("full_name"), code)
        except Exception as e:
            logger.error(f"Failed to send password reset email: {type(e).__name__}")
            return jsonify({
                "success": False,
                "error": "Failed to send password reset email. Please check SMTP configuration."
            }), 500
        log_session_audit(
            user["id"],
            "PASSWORD_RESET_REQUESTED",
            details={"email": user["email"], "auth_provider": user.get("auth_provider", "LOCAL")},
        )

    return jsonify({
        "success": True,
        "message": f"If an account with {email} exists, a 6-digit password reset code has been sent to it."
    }), 200


@auth_bp.route('/verify-reset-code', methods=['POST'])
def verify_reset_code():
    """Step 2 of Forgot Password: verify the 6-digit OTP and issue a short-lived reset token."""
    data = request.get_json(silent=True) or {}
    email = data.get('email', '').strip().lower()
    code = data.get('code', '').strip()

    if not email or not EMAIL_REGEX.match(email):
        return jsonify({"success": False, "error": "Please enter a valid email address."}), 400
    if not code:
        return jsonify({"success": False, "error": "The 6-digit reset code is required."}), 400

    rate_key = f"reset:{email}"
    allowed, retry_after = limiter.is_allowed(rate_key, max_attempts=5, window_seconds=600)
    if not allowed:
        resp = jsonify({
            "success": False,
            "error": f"Too many verification attempts. Please wait {retry_after} seconds before trying again."
        })
        resp.headers["Retry-After"] = str(retry_after)
        return resp, 429

    limiter.record_attempt(rate_key)

    user, db_err = find_user_by_credential(email)
    if db_err in ("DB_UNAVAILABLE", "DB_ERROR"):
        return jsonify({"success": False, "error": "Database service is currently unavailable."}), 503
    if not user or not user.get("is_active", True):
        return jsonify({"success": False, "error": "Invalid or expired reset code."}), 400

    if not verify_otp(user["email"], code):
        return jsonify({"success": False, "error": "Invalid or expired reset code."}), 400

    limiter.reset(rate_key)
    payload = {
        "uid": int(user["id"]),
        "email": user["email"],
        "purpose": "password_reset",
        "exp": int(time.time()) + 600,
    }
    encoded = base64.urlsafe_b64encode(json.dumps(payload).encode('utf-8')).decode('utf-8')
    sig = hmac.new(Config.SECRET_KEY.encode('utf-8'), encoded.encode('utf-8'), hashlib.sha256).hexdigest()
    reset_token = f"{encoded}.{sig}"

    return jsonify({
        "success": True,
        "message": "Code verified. You can now enter your new password.",
        "reset_token": reset_token,
    }), 200


@auth_bp.route('/reset-password', methods=['POST'])
def reset_password():
    """
    Verify either a signed reset_token (from /verify-reset-code) or (email + code),
    set new password_hash, upgrade auth_provider ('GOOGLE' -> 'BOTH'),
    and revoke all active sessions for the user.
    """
    data = request.get_json(silent=True) or {}
    reset_token = (data.get('reset_token') or '').strip()
    email = data.get('email', '').strip().lower()
    code = data.get('code', '').strip()
    new_password = data.get('new_password') or ''
    confirm_password = data.get('confirm_password') or ''

    if not new_password or len(new_password) < 8:
        return jsonify({"success": False, "error": "New password must be at least 8 characters."}), 400
    if not re.search(r'[A-Za-z]', new_password) or not re.search(r'\d', new_password):
        return jsonify({"success": False, "error": "New password must include at least one letter and one number."}), 400
    if new_password != confirm_password:
        return jsonify({"success": False, "error": "New passwords do not match."}), 400

    user = None
    if reset_token:
        try:
            parts = reset_token.split('.')
            if len(parts) != 2:
                raise ValueError("Invalid token format")
            encoded_p, sig = parts
            expected_sig = hmac.new(Config.SECRET_KEY.encode('utf-8'), encoded_p.encode('utf-8'), hashlib.sha256).hexdigest()
            if not hmac.compare_digest(sig, expected_sig):
                raise ValueError("Signature mismatch")
            rem = len(encoded_p) % 4
            padded = encoded_p + ('=' * ((4 - rem) % 4))
            t_payload = json.loads(base64.urlsafe_b64decode(padded.encode('utf-8')).decode('utf-8'))
            if t_payload.get("purpose") != "password_reset" or t_payload.get("exp", 0) <= time.time():
                raise ValueError("Expired or invalid purpose")
            email = (t_payload.get("email") or "").strip().lower()
        except Exception:
            return jsonify({"success": False, "error": "Reset session expired or invalid. Please request a new code."}), 400

        user, db_err = find_user_by_credential(email)
        if db_err in ("DB_UNAVAILABLE", "DB_ERROR"):
            return jsonify({"success": False, "error": "Database service is currently unavailable."}), 503
        if not user or not user.get("is_active", True):
            return jsonify({"success": False, "error": "Invalid reset session."}), 400
    else:
        if not email or not EMAIL_REGEX.match(email):
            return jsonify({"success": False, "error": "Please enter a valid email address."}), 400
        if not code:
            return jsonify({"success": False, "error": "The 6-digit reset code is required."}), 400

        rate_key = f"reset:{email}"
        allowed, retry_after = limiter.is_allowed(rate_key, max_attempts=5, window_seconds=600)
        if not allowed:
            resp = jsonify({
                "success": False,
                "error": f"Too many reset attempts. Please wait {retry_after} seconds before trying again."
            })
            resp.headers["Retry-After"] = str(retry_after)
            return resp, 429

        limiter.record_attempt(rate_key)

        user, db_err = find_user_by_credential(email)
        if db_err in ("DB_UNAVAILABLE", "DB_ERROR"):
            return jsonify({"success": False, "error": "Database service is currently unavailable."}), 503
        if not user or not user.get("is_active", True):
            return jsonify({"success": False, "error": "Invalid or expired reset code."}), 400

        if not verify_otp(user["email"], code):
            return jsonify({"success": False, "error": "Invalid or expired reset code."}), 400

        limiter.reset(rate_key)
    new_hash = generate_password_hash(new_password)
    new_provider = "BOTH" if user.get("auth_provider") == "GOOGLE" else (user.get("auth_provider") or "LOCAL")

    conn = get_mysql_connection()
    if not conn:
        return jsonify({"success": False, "error": "Database service is currently unavailable."}), 503

    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE users
                SET password_hash = %s,
                    auth_provider = %s,
                    updated_at = NOW()
                WHERE user_id = %s
                """,
                (new_hash, new_provider, user["id"]),
            )
            log_session_audit(
                user["id"],
                "PASSWORD_CHANGED",
                details={"method": "FORGOT_PASSWORD_OTP", "auth_provider": new_provider},
                cursor=cur,
            )
        conn.commit()
    except Exception as e:
        conn.rollback()
        logger.error(f"Error resetting password for user {user['id']}: {e}")
        return jsonify({"success": False, "error": "Failed to reset password."}), 500
    finally:
        conn.close()

    revoked_count = revoke_all_user_sessions(
        user["id"],
        user["id"],
        reason="PASSWORD_CHANGED",
    )

    return jsonify({
        "success": True,
        "message": "Your password has been reset and all active sessions were signed out. You can now sign in.",
        "revoked_sessions": revoked_count,
        "auth_provider": new_provider,
    }), 200


@auth_bp.route('/logout', methods=['POST'])
def logout():
    """Handle user logout and revoke the active server-side session."""
    token = extract_bearer_token()
    if token:
        payload = decode_auth_token(token)
        if payload and payload.get("sid") and payload.get("uid"):
            try:
                revoke_session(payload["sid"], payload["uid"], reason="USER_LOGOUT")
            except Exception as e:
                logger.warning(f"Error revoking session on logout: {e}")

    return jsonify({
        "success": True,
        "message": "Logged out successfully"
    }), 200


@auth_bp.route('/session', methods=['GET'])
def get_session_status():
    """Return authoritative session timestamps and role policy without resetting inactivity."""
    _user, _role, session_data, err = authenticate_request(touch=False)
    if err:
        return err
    return jsonify({"success": True, "session": session_data}), 200


@auth_bp.route('/session/heartbeat', methods=['POST'])
def session_heartbeat():
    """Record meaningful user activity and slide the inactivity window (never past 8h absolute)."""
    user, _role, session_data, err = authenticate_request(touch=True)
    if err:
        return err
    refreshed, sess_err = validate_and_touch_session(
        session_data["session_id"],
        user["id"],
        current_role=user.get("role"),
        touch=True,
        force_touch=True,
    )
    if sess_err:
        return jsonify({"success": False, "error": sess_err[0], "code": sess_err[1]}), 401
    return jsonify({"success": True, "session": refreshed}), 200


@auth_bp.route('/session/renew', methods=['POST'])
def session_renew():
    """Explicit 'Stay Logged In' renewal endpoint. Rejects expired or revoked sessions."""
    user, _role, session_data, err = authenticate_request(touch=False)
    if err:
        return err
    renewed, sess_err = renew_session(
        session_data["session_id"],
        user["id"],
        current_role=user.get("role"),
    )
    if sess_err:
        return jsonify({"success": False, "error": sess_err[0], "code": sess_err[1]}), 401
    return jsonify({"success": True, "message": "Session renewed.", "session": renewed}), 200


@auth_bp.route('/sessions', methods=['GET'])
def list_my_sessions():
    """List the authenticated user's own sessions (user-level session management)."""
    user, _role, session_data, err = authenticate_request(touch=False)
    if err:
        return err
    sessions = list_user_sessions(user["id"], current_session_id=session_data["session_id"])
    return jsonify({"success": True, "data": sessions, "count": len(sessions)}), 200


@auth_bp.route('/sessions/<string:target_session_id>', methods=['DELETE'])
def revoke_my_session(target_session_id):
    """Allow a user to revoke one of their own sessions."""
    user, _role, session_data, err = authenticate_request(touch=False)
    if err:
        return err

    my_sessions = list_user_sessions(user["id"], current_session_id=session_data["session_id"])
    target = next((s for s in my_sessions if s["session_id"] == target_session_id), None)
    if not target:
        return jsonify({"success": False, "error": "Session not found for your account."}), 404

    reason = "USER_LOGOUT" if target_session_id == session_data["session_id"] else "USER_REVOKED_OTHER_SESSION"
    res = revoke_session(target_session_id, user["id"], reason=reason)
    return jsonify({"success": True, "message": "Session revoked.", "data": res}), 200


@auth_bp.route('/sessions/revoke-others', methods=['POST'])
def revoke_my_other_sessions():
    """Revoke all other active sessions belonging to the authenticated user."""
    user, _role, session_data, err = authenticate_request(touch=False)
    if err:
        return err
    revoked_count = revoke_all_user_sessions(
        user["id"],
        user["id"],
        except_session_id=session_data["session_id"],
        reason="USER_REVOKED_OTHER_SESSIONS",
    )
    return jsonify({
        "success": True,
        "message": f"Revoked {revoked_count} other active session(s).",
        "revoked_count": revoked_count,
    }), 200


@auth_bp.route('/change-password', methods=['POST'])
def change_password():
    """
    Standard authenticated password-change endpoint:
    1. Validates active session & user account via authenticate_request()
    2. Rate-limits failed current-password attempts
    3. Verifies current password against MySQL password_hash
    4. Enforces password policy (>= 8 chars, letter + digit, not equal to current password)
    5. Updates password_hash and revokes other active sessions (or all sessions if requested)
    6. Records PASSWORD_CHANGED security event in audit_logs (never logging passwords)
    """
    user, _role, session_data, err = authenticate_request(touch=True)
    if err:
        return err

    data = request.get_json(silent=True) or {}
    current_password = data.get('current_password') or ''
    new_password = data.get('new_password') or ''
    confirm_password = data.get('confirm_password') or ''
    sign_out_all_devices = bool(data.get('sign_out_all_devices', False))

    if not current_password:
        return jsonify({"success": False, "error": "Current password is required."}), 400
    if not new_password or len(new_password) < 8:
        return jsonify({"success": False, "error": "New password must be at least 8 characters."}), 400
    if not re.search(r'[A-Za-z]', new_password) or not re.search(r'\d', new_password):
        return jsonify({"success": False, "error": "New password must include at least one letter and one number."}), 400
    if new_password != confirm_password:
        return jsonify({"success": False, "error": "New passwords do not match."}), 400
    if new_password == current_password:
        return jsonify({"success": False, "error": "New password must be different from your current password."}), 400

    rate_key = f"chpwd:{user['id']}"
    allowed, retry_after = limiter.is_allowed(rate_key, max_attempts=5, window_seconds=900)
    if not allowed:
        resp = jsonify({
            "success": False,
            "error": f"Too many incorrect password attempts. Please wait {retry_after} seconds."
        })
        resp.headers["Retry-After"] = str(retry_after)
        return resp, 429

    conn = get_mysql_connection()
    if not conn:
        return jsonify({"success": False, "error": "Database service is currently unavailable."}), 503

    try:
        with conn.cursor() as cur:
            cur.execute("SELECT password_hash FROM users WHERE user_id = %s", (user["id"],))
            row = cur.fetchone()
            if not row or not row.get("password_hash"):
                return jsonify({"success": False, "error": "Password login is not enabled for this account."}), 400

            if not check_password_hash(row["password_hash"], current_password):
                limiter.record_attempt(rate_key)
                log_session_audit(
                    user["id"],
                    "PASSWORD_CHANGE_FAILED",
                    session_id=session_data["session_id"],
                    details={"reason": "INCORRECT_CURRENT_PASSWORD"},
                    cursor=cur,
                )
                conn.commit()
                return jsonify({"success": False, "error": "Current password is incorrect."}), 401

            limiter.reset(rate_key)
            new_hash = generate_password_hash(new_password)
            cur.execute(
                "UPDATE users SET password_hash = %s, updated_at = NOW() WHERE user_id = %s",
                (new_hash, user["id"]),
            )
            log_session_audit(
                user["id"],
                "PASSWORD_CHANGED",
                session_id=session_data["session_id"],
                details={"sign_out_all_devices": sign_out_all_devices},
                cursor=cur,
            )
        conn.commit()
    except Exception as e:
        conn.rollback()
        logger.error(f"Error changing password for user {user['id']}: {e}")
        return jsonify({"success": False, "error": "Failed to update password."}), 500
    finally:
        conn.close()

    except_sid = None if sign_out_all_devices else session_data["session_id"]
    revoked_count = revoke_all_user_sessions(
        user["id"],
        user["id"],
        except_session_id=except_sid,
        reason="PASSWORD_CHANGED",
    )

    return jsonify({
        "success": True,
        "message": (
            "Password updated and all sessions signed out. Please sign in with your new password."
            if sign_out_all_devices
            else f"Password updated successfully. {revoked_count} other active session(s) signed out."
        ),
        "revoked_sessions": revoked_count,
        "signed_out_current": sign_out_all_devices,
    }), 200


@auth_bp.route('/google', methods=['POST'])
def google_login():
    data = request.get_json(silent=True) or {}
    token = data.get('credential')
    if not token:
        return jsonify({"success": False, "error": "Missing Google credential token."}), 400

    if not Config.GOOGLE_CLIENT_ID:
        return jsonify({"success": False, "error": "Google authentication is not configured on this server."}), 500

    try:
        idinfo = id_token.verify_oauth2_token(
            token, 
            google_requests.Request(), 
            Config.GOOGLE_CLIENT_ID
        )
        email = idinfo.get('email')
        name = idinfo.get('name', email.split('@')[0])
        if not email:
            return jsonify({"success": False, "error": "Email not provided by Google."}), 400

        user, err = find_or_create_google_user(email, name)
        if err or not user:
            status_code = 503 if "unavailable" in str(err).lower() else 400
            return jsonify({"success": False, "error": err or "Failed to authenticate user."}), status_code

        client_ip = request.headers.get('X-Forwarded-For', request.remote_addr or 'unknown').split(',')[0].strip()
        device_info = (request.headers.get("User-Agent") or "Unknown Browser")[:255]
        session_data = create_session(
            user['id'],
            user['role'],
            device_info=device_info,
            ip_address=client_ip,
        )
        log_session_audit(
            user['id'],
            "AUTH_GOOGLE_LOGIN_SUCCESS",
            session_id=session_data["session_id"],
            details={"role": session_data["policy_role"], "ip_address": client_ip},
        )
        auth_token = generate_auth_token(user['id'], user['role'], remember_me=True, session_id=session_data["session_id"])
        return jsonify({
            "success": True,
            "token": auth_token,
            "user": user,
            "session": session_data,
            "message": "Signed in with Google successfully."
        }), 200
    except ValueError:
        return jsonify({"success": False, "error": "Invalid Google token."}), 401
    except Exception as e:
        logger.error(f"Google authentication failed: {type(e).__name__}")
        return jsonify({"success": False, "error": "Google authentication failed. Please try again."}), 500