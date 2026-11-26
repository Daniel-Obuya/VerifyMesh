import logging
import pymysql
from pymysql.cursors import DictCursor
from werkzeug.security import generate_password_hash, check_password_hash
from backend.config import Config
from datetime import datetime, timedelta, date
from decimal import Decimal
import json
import os
import uuid
import math
import secrets

logger = logging.getLogger('verifymesh.db')

ROLE_MAP = {
    "ADMIN": "Administrator",
    "AGENT": "Agent",
    "Administrator": "Administrator",
    "Agent": "Agent",
    "WORKFORCE_OFFICER": "Workforce Officer",
    "Workforce Officer": "Workforce Officer",
    "PLATFORM_ADMIN": "Platform Administrator",
    "Platform Administrator": "Platform Administrator",
}

def normalize_role(raw_role):
    """Convert DB role strings (ADMIN/AGENT) to frontend role strings (Administrator/Agent)."""
    return ROLE_MAP.get(raw_role, raw_role)

def log_audit_event(user_id, action, entity_type=None, entity_id=None, description=None, cursor=None):
    """Insert a record into audit_logs table transactionally."""
    def _do_log(cur):
        cur.execute("""
            INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
            VALUES (%s, %s, %s, %s, %s, NOW())
        """, (user_id, action, entity_type, entity_id, description))

    if cursor:
        _do_log(cursor)
        return True

    conn = get_mysql_connection()
    if not conn:
        return False
    try:
        with conn.cursor() as cur:
            _do_log(cur)
        conn.commit()
        return True
    except Exception as e:
        conn.rollback()
        logger.error(f"Failed to log audit event: {e}")
        return False
    finally:
        conn.close()

PENDING_SIGNUPS = {}

def get_mysql_connection():
    """Attempt to establish a MySQL connection using configured parameters."""
    try:
        connection = pymysql.connect(
            host=Config.DB_HOST,
            port=Config.DB_PORT,
            user=Config.DB_USER,
            password=Config.DB_PASSWORD,
            database=Config.DB_NAME,
            cursorclass=DictCursor,
            connect_timeout=2
        )
        return connection
    except Exception as e:
        logger.error(f"MySQL connection error: {e}")
        return None

def check_mysql_status():
    """Verify if MySQL database and tables exist."""
    conn = get_mysql_connection()
    if conn:
        try:
            with conn.cursor() as cursor:
                cursor.execute("SHOW TABLES LIKE 'users'")
                result = cursor.fetchone()
                return bool(result)
        finally:
            conn.close()
    return False

# Binary Competency Mappings
# Model predicts exactly two outcomes: 'Eligible' (code 1) and 'Not Eligible' (code 0).
DECISION_TO_ENUM = {
    "1": "ELIGIBLE",
    "0": "NOT_ELIGIBLE",
    1: "ELIGIBLE",
    0: "NOT_ELIGIBLE",
    # Legacy fallbacks for historical tests/records
    "2": "ELIGIBLE",
    2: "ELIGIBLE",
}

# Concept A: Agent Competency Labels (Binary permitted outcomes)
COMPETENCY_ENUM_TO_LABEL = {
    "ELIGIBLE": "Eligible",
    "NOT_ELIGIBLE": "Not Eligible",
    # Legacy fallbacks
    "COMPETENT": "Eligible",
    "ADVANCED": "Eligible",
    "BASIC": "Not Eligible",
    "NEEDS_IMPROVEMENT": "Not Eligible",
    "Needs Improvement": "Not Eligible",
    "Basic": "Not Eligible",
    "Competent": "Eligible",
    "Advanced": "Eligible",
}

# Bidirectional mapping from display labels / enum names back to MySQL ENUM values
COMPETENCY_LABEL_TO_ENUM = {
    "Eligible": "ELIGIBLE",
    "Not Eligible": "NOT_ELIGIBLE",
    "ELIGIBLE": "ELIGIBLE",
    "NOT_ELIGIBLE": "NOT_ELIGIBLE",
    # Legacy fallbacks
    "Needs Improvement": "NOT_ELIGIBLE",
    "Basic": "NOT_ELIGIBLE",
    "Competent": "ELIGIBLE",
    "Advanced": "ELIGIBLE",
    "NEEDS_IMPROVEMENT": "NOT_ELIGIBLE",
    "BASIC": "NOT_ELIGIBLE",
    "COMPETENT": "ELIGIBLE",
    "ADVANCED": "ELIGIBLE",
}

# Competency hierarchy ranking for requirement evaluations (Binary scale: 1=Not Eligible, 2=Eligible)
COMPETENCY_RANKS = {
    "NOT_ELIGIBLE": 1,
    "Not Eligible": 1,
    "ELIGIBLE": 2,
    "Eligible": 2,
    # Legacy ranks
    "NEEDS_IMPROVEMENT": 1,
    "Needs Improvement": 1,
    "BASIC": 1,
    "Basic": 1,
    "COMPETENT": 2,
    "Competent": 2,
    "ADVANCED": 2,
    "Advanced": 2,
}

# Concept B: Agent Evaluation Decisions (Identical to binary competency outcome)
DECISION_TO_LABEL = {
    "1": "Eligible",
    "0": "Not Eligible",
    1: "Eligible",
    0: "Not Eligible",
    # Legacy fallback
    "2": "Eligible",
    2: "Eligible"
}

ENUM_TO_DECISION = {
    "ELIGIBLE": {"decision": "1", "code": 1, "label": "Eligible"},
    "NOT_ELIGIBLE": {"decision": "0", "code": 0, "label": "Not Eligible"},
    # Legacy fallbacks
    "NEEDS_IMPROVEMENT": {"decision": "0", "code": 0, "label": "Not Eligible"},
    "BASIC": {"decision": "0", "code": 0, "label": "Not Eligible"},
    "COMPETENT": {"decision": "1", "code": 1, "label": "Eligible"},
    "ADVANCED": {"decision": "1", "code": 1, "label": "Eligible"}
}

def get_or_create_reference_records(cursor):
    """
    Ensure the required exam and model reference records exist in MySQL using unique constraints.
    Does not assume IDs 1 or overwrite existing records.
    """
    # 1. Category
    cursor.execute("SELECT category_id FROM categories ORDER BY category_id ASC LIMIT 1")
    cat_row = cursor.fetchone()
    if not cat_row:
        cursor.execute("INSERT INTO categories (category_name, description) VALUES ('Competency Assessment', 'Default assessment category')")
        category_id = cursor.lastrowid
    else:
        category_id = cat_row["category_id"] if isinstance(cat_row, dict) else cat_row[0]

    # 2. Exam
    cursor.execute("SELECT exam_id FROM exams WHERE exam_name = %s LIMIT 1", ('VerifyMesh Competency Assessment',))
    exam_row = cursor.fetchone()
    if not exam_row:
        cursor.execute("""
            INSERT INTO exams (category_id, exam_name, description, passing_score, status)
            VALUES (%s, %s, %s, %s, 'ACTIVE')
        """, (category_id, 'VerifyMesh Competency Assessment', 'Standard assessment for agent competency & eligibility', 70.00))
        exam_id = cursor.lastrowid
    else:
        exam_id = exam_row["exam_id"] if isinstance(exam_row, dict) else exam_row[0]

    # 3. Model
    cursor.execute("SELECT model_id FROM ml_models WHERE is_active = 1 ORDER BY model_id DESC LIMIT 1")
    model_row = cursor.fetchone()
    if not model_row:
        cursor.execute("""
            INSERT INTO ml_models (model_name, model_version, algorithm, feature_set_version, accuracy, macro_f1, is_active)
            VALUES (%s, %s, %s, %s, %s, %s, 1)
        """, ('BinaryGatekeeperRandomForest', '2.0.0', 'StandardScaler + RandomForestClassifier', '15-features-engineered', 0.7450, 0.7400))
        model_id = cursor.lastrowid
    else:
        model_id = model_row["model_id"] if isinstance(model_row, dict) else model_row[0]

    return exam_id, model_id

def get_agent_assessment(user_id):
    """
    Retrieve latest completed assessment and competency details from MySQL.
    Uses real tables agents, ml_predictions, exam_results, and audit_logs.
    Preserves audit history and respects non-destructive resets.
    """
    conn = get_mysql_connection()
    if not conn:
        logger.warning(f"MySQL unavailable when retrieving assessment for user_id {user_id}")
        return None

    try:
        with conn.cursor() as cursor:
            # Verify user has an agent record
            cursor.execute("SELECT agent_id FROM agents WHERE user_id = %s LIMIT 1", (user_id,))
            agent_row = cursor.fetchone()
            if not agent_row:
                return None
            agent_id = agent_row["agent_id"]

            # Check for non-destructive reset using auto-increment log_id
            cursor.execute("""
                SELECT log_id, created_at FROM audit_logs 
                WHERE user_id = %s AND action = 'ASSESSMENT_RESET_REQUESTED'
                ORDER BY log_id DESC LIMIT 1
            """, (user_id,))
            reset_row = cursor.fetchone()
            reset_log_id = reset_row["log_id"] if reset_row else None

            cursor.execute("""
                SELECT log_id FROM audit_logs
                WHERE user_id = %s AND action = 'ASSESSMENT_COMPLETED'
                ORDER BY log_id DESC LIMIT 1
            """, (user_id,))
            completed_row = cursor.fetchone()
            completed_log_id = completed_row["log_id"] if completed_row else None

            # If reset occurred without a subsequent assessment completion, treat as unassessed
            if reset_log_id and (not completed_log_id or reset_log_id > completed_log_id):
                return None

            # Retrieve latest prediction and exam result
            cursor.execute("""
                SELECT 
                    mp.prediction_id,
                    mp.agent_id,
                    mp.predicted_competency,
                    mp.confidence,
                    mp.predicted_at,
                    er.exam_result_id,
                    er.assessment_score,
                    er.passed,
                    er.attempt_number,
                    er.completed_at
                FROM ml_predictions mp
                JOIN exam_results er ON er.exam_result_id = mp.exam_result_id
                WHERE mp.agent_id = %s
                ORDER BY mp.predicted_at DESC, mp.prediction_id DESC
                LIMIT 1
            """, (agent_id,))
            pred_row = cursor.fetchone()

            if not pred_row:
                return None

            # Retrieve detailed assessment payload from audit log if available
            cursor.execute("""
                SELECT description FROM audit_logs
                WHERE user_id = %s AND action = 'ASSESSMENT_COMPLETED' AND entity_id = %s
                ORDER BY created_at DESC LIMIT 1
            """, (user_id, pred_row["prediction_id"]))
            audit_row = cursor.fetchone()

            raw_payload = {}
            if audit_row and audit_row.get("description"):
                try:
                    raw_payload = json.loads(audit_row["description"])
                except Exception:
                    raw_payload = {}

            enum_val = pred_row["predicted_competency"]
            competency_label = COMPETENCY_ENUM_TO_LABEL.get(enum_val, "Eligible" if enum_val in ("ELIGIBLE", "COMPETENT", "ADVANCED") else "Not Eligible")
            mapped = ENUM_TO_DECISION.get(enum_val, {"decision": "1" if competency_label == "Eligible" else "0", "label": competency_label})
            decision_label = mapped["label"]
            is_eligible = (competency_label == "Eligible")

            raw_conf = float(pred_row["confidence"]) if pred_row["confidence"] is not None else 0.0
            conf_pct = raw_conf * 100.0 if raw_conf <= 1.0 else raw_conf

            assessment_data = raw_payload.get("assessment_data") or {
                "assessment_score": float(pred_row["assessment_score"])
            }
            prediction_data = raw_payload.get("prediction_data") or {
                "decision": mapped["decision"],
                "prediction": competency_label,
                "predicted_competency": competency_label,
                "evaluation_decision": decision_label,
                "confidence": conf_pct,
                "is_eligible": is_eligible,
                "probabilities": {
                    "Eligible": round(conf_pct if is_eligible else (100.0 - conf_pct), 1),
                    "Not Eligible": round((100.0 - conf_pct) if is_eligible else conf_pct, 1)
                }
            }

            return {
                "user_id": user_id,
                "agent_id": agent_id,
                "attempt_number": pred_row["attempt_number"],
                "assessment": assessment_data,
                "competency_level": competency_label,
                "competency_status": competency_label,
                "evaluation_decision": decision_label,
                "is_eligible": is_eligible,
                "confidence": conf_pct,
                "prediction_data": prediction_data,
                "completed_at": pred_row["completed_at"].isoformat() if hasattr(pred_row["completed_at"], "isoformat") else str(pred_row["completed_at"])
            }
    except Exception as e:
        logger.error(f"Error reading agent assessment from MySQL: {e}")
        return None
    finally:
        conn.close()

class CooldownActiveError(Exception):
    """Raised when an agent attempts a retake before the configured cooldown window has elapsed."""
    def __init__(self, remaining_seconds, message=None):
        self.remaining_seconds = remaining_seconds
        super().__init__(message or f"Assessment retake cooldown is active. Please wait {int(remaining_seconds)} seconds before retaking.")

class AttemptLimitReachedError(Exception):
    """Raised when an agent has reached the maximum permitted attempts for a topic or exam."""
    def __init__(self, message="Maximum assessment attempts reached. Contact a workforce officer."):
        super().__init__(message)


def check_agent_assessment_cooldown(agent_id, exam_id, cooldown_seconds=None):
    """
    Check if the agent is within the configurable cooldown period following their last submitted attempt.
    Also honors ASSESSMENT_RESET_REQUESTED audit events (which reset demo/testing cooldown).
    Returns (in_cooldown: bool, remaining_seconds: float, last_submitted_at: datetime).
    """
    if cooldown_seconds is None:
        cooldown_seconds = getattr(Config, 'ASSESSMENT_COOLDOWN_SECONDS', 300)

    if cooldown_seconds <= 0:
        return False, 0.0, None

    conn = get_mysql_connection()
    if not conn:
        return False, 0.0, None

    try:
        with conn.cursor() as cursor:
            # Check for demo reset event
            cursor.execute("SELECT user_id FROM agents WHERE agent_id = %s LIMIT 1", (agent_id,))
            ag = cursor.fetchone()
            user_id = ag["user_id"] if ag else None

            last_reset_time = None
            last_reset_attempt_id = 0
            if user_id:
                cursor.execute("""
                    SELECT entity_id, created_at FROM audit_logs 
                    WHERE user_id = %s AND action = 'ASSESSMENT_RESET_REQUESTED'
                    ORDER BY log_id DESC LIMIT 1
                """, (user_id,))
                reset_row = cursor.fetchone()
                if reset_row:
                    last_reset_time = reset_row["created_at"]
                    last_reset_attempt_id = int(reset_row.get("entity_id") or 0)

            # Query most recent submitted attempt on this exam
            cursor.execute("""
                SELECT attempt_id, submitted_at FROM assessment_attempts
                WHERE agent_id = %s AND exam_id = %s AND status = 'SUBMITTED'
                ORDER BY submitted_at DESC, attempt_id DESC LIMIT 1
            """, (agent_id, exam_id))
            row = cursor.fetchone()

            last_submitted = row["submitted_at"] if row and row.get("submitted_at") else None
            last_attempt_id = int(row.get("attempt_id") or 0) if row else 0

            if not last_submitted:
                cursor.execute("""
                    SELECT completed_at FROM exam_results
                    WHERE agent_id = %s AND exam_id = %s
                    ORDER BY completed_at DESC LIMIT 1
                """, (agent_id, exam_id))
                er_row = cursor.fetchone()
                if er_row and er_row.get("completed_at"):
                    last_submitted = er_row["completed_at"]

            if not last_submitted:
                return False, 0.0, None

            # If reset covered this attempt (by attempt_id or strict timestamp), cooldown is cleared
            if (last_reset_attempt_id and last_attempt_id and last_attempt_id <= last_reset_attempt_id) or \
               (last_reset_time and last_reset_time > last_submitted):
                return False, 0.0, None

            now = datetime.now()
            elapsed = (now - last_submitted).total_seconds()
            if elapsed < cooldown_seconds:
                remaining = cooldown_seconds - elapsed
                return True, round(remaining, 1), last_submitted

            return False, 0.0, last_submitted
    except Exception as e:
        logger.error(f"Error checking assessment cooldown: {e}")
        return False, 0.0, None
    finally:
        conn.close()


def create_assessment_attempt(agent_id, exam_id, task_id=None, topic_id=None):
    """
    Initiate or resume an assessment attempt for the authenticated agent.
    Enforces cooldown on new attempts and checks maximum attempt limits.
    Generates a cryptographically randomized question selection and option permutation snapshot.
    If an existing IN_PROGRESS attempt exists and has not expired, returns it with its snapshot.
    If an existing IN_PROGRESS attempt has expired, marks it EXPIRED (score=NULL, passed=0) and creates a new one.
    """
    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable. Cannot create assessment attempt.")

    try:
        with conn.cursor() as cursor:
            now = datetime.now()
            # 1. Check for existing IN_PROGRESS attempt
            if topic_id:
                cursor.execute("""
                    SELECT * FROM assessment_attempts
                    WHERE agent_id = %s AND (topic_id = %s OR exam_id = %s) AND status = 'IN_PROGRESS'
                    ORDER BY started_at DESC LIMIT 1
                """, (agent_id, topic_id, exam_id))
            else:
                cursor.execute("""
                    SELECT * FROM assessment_attempts
                    WHERE agent_id = %s AND exam_id = %s AND status = 'IN_PROGRESS'
                    ORDER BY started_at DESC LIMIT 1
                """, (agent_id, exam_id))
            existing = cursor.fetchone()
            if existing:
                if existing["expires_at"] > now:
                    # Valid attempt in progress, return it
                    return serialize_sql_row(existing)
                else:
                    # Expired, update status to EXPIRED (score=NULL, passed=0)
                    cursor.execute("""
                        UPDATE assessment_attempts 
                        SET status = 'EXPIRED', score = NULL, passed = 0, updated_at = NOW()
                        WHERE attempt_id = %s
                    """, (existing["attempt_id"],))

            # 2. Check maximum attempts quota (default 3)
            max_attempts = 3
            if topic_id:
                cursor.execute("SELECT max_attempts FROM assessment_topics WHERE topic_id = %s", (topic_id,))
                top_row = cursor.fetchone()
                if top_row and top_row.get("max_attempts"):
                    max_attempts = int(top_row["max_attempts"])

                # Check if agent has already passed this topic
                cursor.execute("SELECT passed FROM agent_topic_results WHERE agent_id = %s AND topic_id = %s AND passed = 1 LIMIT 1", (agent_id, topic_id))
                if not cursor.fetchone():
                    # Check for administrative overrides in audit_logs
                    cursor.execute("""
                        SELECT COUNT(*) as override_count FROM audit_logs
                        WHERE entity_type = 'agents' AND entity_id = %s AND action = 'ATTEMPT_LIMIT_OVERRIDE_GRANTED'
                    """, (agent_id,))
                    ov_row = cursor.fetchone()
                    extra_attempts = int(ov_row["override_count"] or 0)
                    effective_max = max_attempts + extra_attempts

                    cursor.execute("""
                        SELECT COUNT(*) as att_count FROM assessment_attempts
                        WHERE agent_id = %s AND topic_id = %s AND status IN ('SUBMITTED', 'EXPIRED', 'ABANDONED')
                    """, (agent_id, topic_id))
                    cnt_row = cursor.fetchone()
                    past_attempts = cnt_row["att_count"] if cnt_row else 0
                    if past_attempts >= effective_max:
                        raise AttemptLimitReachedError(f"Maximum assessment attempts ({effective_max}) reached for this topic. Please contact a workforce officer.")

            # 3. Check cooldown policy
            in_cooldown, remaining, _ = check_agent_assessment_cooldown(agent_id, exam_id)
            if in_cooldown:
                raise CooldownActiveError(remaining)

            # 4. Determine next attempt number
            cursor.execute("""
                SELECT COALESCE(MAX(attempt_number), 0) + 1 AS next_attempt
                FROM (
                    SELECT attempt_number FROM assessment_attempts WHERE agent_id = %s AND exam_id = %s
                    UNION ALL
                    SELECT attempt_number FROM exam_results WHERE agent_id = %s AND exam_id = %s
                ) AS combined_attempts
            """, (agent_id, exam_id, agent_id, exam_id))
            att_row = cursor.fetchone()
            attempt_number = att_row["next_attempt"] if att_row else 1

            duration_min = getattr(Config, 'ASSESSMENT_ATTEMPT_DURATION_MINUTES', 30)
            expires_at = now + timedelta(minutes=duration_min)
            attempt_uuid = str(uuid.uuid4())

            # 5. Generate cryptographically randomized question & option snapshot
            import secrets
            rng = secrets.SystemRandom()

            cursor.execute("""
                SELECT question_id, topic_id, exam_id, question_text, question_type, points, correct_answer, options_json, question_order
                FROM exam_questions
                WHERE (topic_id = %s OR (topic_id IS NULL AND exam_id = %s)) AND (status = 'ACTIVE' OR status IS NULL)
                ORDER BY question_order ASC
            """, (topic_id, exam_id))
            raw_questions = cursor.fetchall()

            OPTION_LETTERS = ["A", "B", "C", "D"]
            snapshot_questions = []

            if raw_questions:
                shuffled_q = list(raw_questions)
                rng.shuffle(shuffled_q)

                for q in shuffled_q:
                    q_id = q["question_id"]
                    raw_opts = json.loads(q["options_json"]) if isinstance(q["options_json"], str) else (q["options_json"] or [])
                    shuffled_opts = list(raw_opts)
                    rng.shuffle(shuffled_opts)

                    display_to_original = {}
                    formatted_opts = []
                    for idx, opt in enumerate(shuffled_opts):
                        opt_letter = OPTION_LETTERS[idx] if idx < len(OPTION_LETTERS) else str(idx + 1)
                        if isinstance(opt, dict):
                            orig_id = opt.get("option_id", opt_letter)
                            opt_text = opt.get("text", str(opt))
                        else:
                            orig_id = opt_letter
                            opt_text = str(opt)
                        display_to_original[opt_letter] = orig_id
                        formatted_opts.append({
                            "option_id": opt_letter,
                            "text": opt_text
                        })

                    snapshot_questions.append({
                        "question_id": q_id,
                        "display_to_original": display_to_original,
                        "options": formatted_opts
                    })

            snapshot_json = json.dumps({
                "version": 1,
                "topic_id": topic_id,
                "exam_id": exam_id,
                "questions": snapshot_questions
            }) if snapshot_questions else None

            topic_ver = 1
            if topic_id:
                cursor.execute("SELECT version FROM assessment_topics WHERE topic_id = %s", (topic_id,))
                ver_row = cursor.fetchone()
                if ver_row and ver_row.get("version"):
                    topic_ver = int(ver_row["version"])

            cursor.execute("""
                INSERT INTO assessment_attempts 
                (attempt_uuid, agent_id, exam_id, topic_id, task_id, attempt_number, status, started_at, expires_at, question_snapshot_json, topic_version)
                VALUES (%s, %s, %s, %s, %s, %s, 'IN_PROGRESS', %s, %s, %s, %s)
            """, (attempt_uuid, agent_id, exam_id, topic_id, task_id, attempt_number, now, expires_at, snapshot_json, topic_ver))
            attempt_id = cursor.lastrowid

            cursor.execute("SELECT * FROM assessment_attempts WHERE attempt_id = %s", (attempt_id,))
            new_attempt = cursor.fetchone()

        conn.commit()
        return serialize_sql_row(new_attempt)
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def save_agent_topic_result(agent_id, topic_id, score, passed, answers_json=None, attempt_id=None, cursor=None):
    """
    Persist an authoritative topic assessment result into agent_topic_results.
    Supports sharing an active cursor/transaction to prevent deadlock.
    """
    ans_str = json.dumps(answers_json) if isinstance(answers_json, (dict, list)) else answers_json
    if cursor is not None:
        cursor.execute("""
            INSERT INTO agent_topic_results (agent_id, topic_id, attempt_id, score, passed, answers_json, completed_at)
            VALUES (%s, %s, %s, %s, %s, %s, NOW())
        """, (agent_id, topic_id, attempt_id, score, 1 if passed else 0, ans_str))
        return cursor.lastrowid

    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database connection unavailable.")
    try:
        with conn.cursor() as cur:
            cur.execute("""
                INSERT INTO agent_topic_results (agent_id, topic_id, attempt_id, score, passed, answers_json, completed_at)
                VALUES (%s, %s, %s, %s, %s, %s, NOW())
            """, (agent_id, topic_id, attempt_id, score, 1 if passed else 0, ans_str))
            result_id = cur.lastrowid
        conn.commit()
        return result_id
    except Exception as e:
        conn.rollback()
        logger.error(f"Failed to save agent topic result: {e}")
        raise
    finally:
        conn.close()


def get_assessment_topics_list():
    """Retrieve all active assessment topics with metadata."""
    conn = get_mysql_connection()
    if not conn:
        return []
    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                SELECT 
                    top.topic_id, 
                    top.topic_name, 
                    top.category_id, 
                    top.description, 
                    top.passing_score, 
                    top.estimated_minutes,
                    top.max_attempts,
                    top.version,
                    top.status,
                    c.category_name,
                    MAX(eq.exam_id) AS exam_id,
                    COUNT(eq.question_id) AS total_questions,
                    COUNT(eq.question_id) AS question_count
                FROM assessment_topics top
                LEFT JOIN categories c ON top.category_id = c.category_id
                LEFT JOIN exam_questions eq ON top.topic_id = eq.topic_id
                WHERE top.status = 'ACTIVE'
                GROUP BY top.topic_id
                ORDER BY top.topic_id ASC
            """)
            rows = cursor.fetchall()
            return [serialize_sql_row(r) for r in rows]
    except Exception as e:
        logger.error(f"Error fetching assessment topics list: {e}")
        return []
    finally:
        conn.close()


def get_assessment_topic_by_id(topic_id):
    """Fetch single topic by topic_id."""
    conn = get_mysql_connection()
    if not conn:
        return None
    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                SELECT 
                    top.topic_id, 
                    top.topic_name, 
                    top.category_id, 
                    top.description, 
                    top.passing_score, 
                    top.estimated_minutes,
                    top.max_attempts,
                    top.version,
                    top.status,
                    c.category_name,
                    COUNT(eq.question_id) AS total_questions
                FROM assessment_topics top
                LEFT JOIN categories c ON top.category_id = c.category_id
                LEFT JOIN exam_questions eq ON top.topic_id = eq.topic_id
                WHERE top.topic_id = %s AND top.status = 'ACTIVE'
                GROUP BY top.topic_id
                LIMIT 1
            """, (topic_id,))
            row = cursor.fetchone()
            return serialize_sql_row(row) if row else None
    except Exception as e:
        logger.error(f"Error fetching topic {topic_id}: {e}")
        return None
    finally:
        conn.close()


def admin_create_assessment_topic(admin_user_id, data):
    """
    Workforce Officer creates an assessment topic with audit logging.
    """
    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable.")
    try:
        with conn.cursor() as cursor:
            name = data.get("topic_name")
            cat_id = data.get("category_id")
            desc = data.get("description", "")
            passing = float(data.get("passing_score", 70.0))
            est_min = int(data.get("estimated_minutes", 10))
            max_att = int(data.get("max_attempts", 3))

            cursor.execute("""
                INSERT INTO assessment_topics (topic_name, category_id, description, passing_score, estimated_minutes, max_attempts, status, version)
                VALUES (%s, %s, %s, %s, %s, %s, 'ACTIVE', 1)
            """, (name, cat_id, desc, passing, est_min, max_att))
            new_id = cursor.lastrowid

            # Audit trail
            cursor.execute("""
                INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                VALUES (%s, 'ASSESSMENT_TOPIC_CREATED', 'assessment_topics', %s, %s, NOW())
            """, (admin_user_id, new_id, json.dumps({
                "topic_id": new_id,
                "topic_name": name,
                "passing_score": passing,
                "max_attempts": max_att,
                "version": 1,
                "created_by": admin_user_id
            })))
            conn.commit()
            return new_id
    finally:
        conn.close()


def admin_update_assessment_topic(admin_user_id, topic_id, data):
    """
    Workforce Officer updates an assessment topic configuration.
    Increments topic version so future attempts reflect new version while
    historical attempts remain locked to their snapshot version.
    """
    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable.")
    try:
        with conn.cursor() as cursor:
            cursor.execute("SELECT * FROM assessment_topics WHERE topic_id = %s", (topic_id,))
            current = cursor.fetchone()
            if not current:
                return False, f"Topic {topic_id} not found."

            new_name = data.get("topic_name", current["topic_name"])
            new_desc = data.get("description", current["description"])
            new_passing = float(data.get("passing_score", current["passing_score"]))
            new_est_min = int(data.get("estimated_minutes", current["estimated_minutes"]))
            new_max_att = int(data.get("max_attempts", current.get("max_attempts", 3)))
            new_status = data.get("status", current["status"])

            old_version = int(current.get("version") or 1)
            new_version = old_version + 1

            cursor.execute("""
                UPDATE assessment_topics
                SET topic_name = %s,
                    description = %s,
                    passing_score = %s,
                    estimated_minutes = %s,
                    max_attempts = %s,
                    status = %s,
                    version = %s,
                    updated_at = NOW()
                WHERE topic_id = %s
            """, (new_name, new_desc, new_passing, new_est_min, new_max_att, new_status, new_version, topic_id))

            # Audit trail
            cursor.execute("""
                INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                VALUES (%s, 'ASSESSMENT_TOPIC_UPDATED', 'assessment_topics', %s, %s, NOW())
            """, (admin_user_id, topic_id, json.dumps({
                "topic_id": topic_id,
                "previous_passing_score": float(current["passing_score"]),
                "new_passing_score": new_passing,
                "previous_max_attempts": int(current.get("max_attempts") or 3),
                "new_max_attempts": new_max_att,
                "previous_version": old_version,
                "new_version": new_version,
                "updated_by": admin_user_id
            })))
            conn.commit()
            return True, None
    finally:
        conn.close()


def admin_get_topic_questions(topic_id):
    """
    Admin-only: Retrieve all questions for a topic including correct_answer and internal points.
    """
    conn = get_mysql_connection()
    if not conn:
        return []
    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                SELECT question_id, topic_id, exam_id, question_text, question_type, points, correct_answer, options_json, question_order, status
                FROM exam_questions
                WHERE topic_id = %s
                ORDER BY question_order ASC, question_id ASC
            """, (topic_id,))
            rows = cursor.fetchall()
            return [serialize_sql_row(r) for r in rows]
    finally:
        conn.close()


def get_topic_questions(topic_id, attempt_id=None):
    """
    Fetch formatted questions for a specific topic (omits correct_answer).
    If attempt_id is provided and holds a frozen question_snapshot_json,
    returns the exact randomized questions and options assigned to that attempt.
    """
    conn = get_mysql_connection()
    if not conn:
        return []
    try:
        with conn.cursor() as cursor:
            # Check for attempt snapshot
            if attempt_id:
                cursor.execute("SELECT question_snapshot_json FROM assessment_attempts WHERE attempt_id = %s", (attempt_id,))
                att_row = cursor.fetchone()
                if att_row and att_row.get("question_snapshot_json"):
                    snapshot = json.loads(att_row["question_snapshot_json"]) if isinstance(att_row["question_snapshot_json"], str) else att_row["question_snapshot_json"]
                    snap_questions = snapshot.get("questions", [])
                    if snap_questions:
                        q_ids = [sq["question_id"] for sq in snap_questions]
                        format_strings = ','.join(['%s'] * len(q_ids))
                        cursor.execute(f"""
                            SELECT question_id, topic_id, exam_id, question_text, question_type, points
                            FROM exam_questions
                            WHERE question_id IN ({format_strings})
                        """, tuple(q_ids))
                        db_q_map = {r["question_id"]: r for r in cursor.fetchall()}

                        result_questions = []
                        for idx, sq in enumerate(snap_questions):
                            q_id = sq["question_id"]
                            db_q = db_q_map.get(q_id)
                            if db_q:
                                result_questions.append({
                                    "question_id": q_id,
                                    "topic_id": db_q.get("topic_id"),
                                    "question_text": db_q["question_text"],
                                    "question_type": db_q["question_type"],
                                    "points": float(db_q["points"]),
                                    "options": sq.get("options", []),
                                    "question_order": idx + 1
                                })
                        return result_questions

            cursor.execute("""
                SELECT question_id, topic_id, exam_id, question_text, question_type, points, options_json, question_order
                FROM exam_questions
                WHERE topic_id = %s AND (status = 'ACTIVE' OR status IS NULL)
                ORDER BY question_order ASC
            """, (topic_id,))
            raw_questions = cursor.fetchall()
            OPTION_LETTERS = ["A", "B", "C", "D"]
            questions = []
            for q in raw_questions:
                raw_opts = json.loads(q["options_json"]) if isinstance(q["options_json"], str) else (q["options_json"] or [])
                formatted_opts = []
                for idx, opt in enumerate(raw_opts):
                    opt_letter = OPTION_LETTERS[idx] if idx < len(OPTION_LETTERS) else str(idx + 1)
                    if isinstance(opt, dict):
                        formatted_opts.append({
                            "option_id": opt.get("option_id", opt_letter),
                            "text": opt.get("text", str(opt))
                        })
                    else:
                        formatted_opts.append({
                            "option_id": opt_letter,
                            "text": str(opt)
                        })
                questions.append({
                    "question_id": q["question_id"],
                    "topic_id": q["topic_id"],
                    "question_text": q["question_text"],
                    "question_type": q["question_type"],
                    "points": float(q["points"]),
                    "options": formatted_opts,
                    "question_order": q["question_order"]
                })
            return questions
    except Exception as e:
        logger.error(f"Error fetching questions for topic {topic_id}: {e}")
        return []
    finally:
        conn.close()


def get_assessment_attempt(attempt_id):
    """Fetch an assessment attempt by integer ID or UUID string."""
    conn = get_mysql_connection()
    if not conn:
        return None

    try:
        with conn.cursor() as cursor:
            if isinstance(attempt_id, int) or (isinstance(attempt_id, str) and str(attempt_id).isdigit()):
                cursor.execute("SELECT * FROM assessment_attempts WHERE attempt_id = %s LIMIT 1", (int(attempt_id),))
            else:
                cursor.execute("SELECT * FROM assessment_attempts WHERE attempt_uuid = %s LIMIT 1", (str(attempt_id),))
            row = cursor.fetchone()
            return serialize_sql_row(row) if row else None
    finally:
        conn.close()


def get_agent_active_attempt(agent_id, exam_id):
    """Fetch current active in-progress assessment attempt for agent and exam."""
    conn = get_mysql_connection()
    if not conn:
        return None

    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                SELECT * FROM assessment_attempts
                WHERE agent_id = %s AND exam_id = %s AND status = 'IN_PROGRESS'
                ORDER BY started_at DESC LIMIT 1
            """, (agent_id, exam_id))
            row = cursor.fetchone()
            return serialize_sql_row(row) if row else None
    finally:
        conn.close()


def get_agent_active_topic_attempt(agent_id, topic_id):
    """
    Fetch current active in-progress assessment attempt for agent and topic.
    If the attempt has expired, updates status to 'EXPIRED' and returns None.
    """
    conn = get_mysql_connection()
    if not conn:
        return None

    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                SELECT * FROM assessment_attempts
                WHERE agent_id = %s AND topic_id = %s AND status = 'IN_PROGRESS'
                ORDER BY started_at DESC LIMIT 1
            """, (agent_id, topic_id))
            row = cursor.fetchone()
            if not row:
                return None

            now = datetime.now()
            expires_at = row["expires_at"]
            if isinstance(expires_at, str):
                try:
                    expires_at = datetime.fromisoformat(expires_at)
                except Exception:
                    expires_at = now

            if now > expires_at:
                cursor.execute("""
                    UPDATE assessment_attempts
                    SET status = 'EXPIRED', score = NULL, passed = 0, updated_at = NOW()
                    WHERE attempt_id = %s
                """, (row["attempt_id"],))
                conn.commit()
                return None

            return serialize_sql_row(row)
    finally:
        conn.close()


def save_attempt_draft_answers(attempt_id, agent_id, answers, incoming_version=None):
    """
    Autosave in-progress draft answers for an active assessment attempt.
    Enforces concurrency control via monotonically increasing answers_version.
    Validates attempt ownership, active IN_PROGRESS status, and expiration.
    Returns (success, new_version, last_saved_at, error_message).
    """
    conn = get_mysql_connection()
    if not conn:
        return False, None, None, "Database unavailable."

    try:
        with conn.cursor() as cursor:
            cursor.execute("SELECT * FROM assessment_attempts WHERE attempt_id = %s LIMIT 1", (attempt_id,))
            attempt = cursor.fetchone()
            if not attempt:
                return False, None, None, f"Assessment attempt {attempt_id} not found."

            if attempt["agent_id"] != agent_id:
                return False, None, None, "Unauthorized: attempt belongs to another agent."

            if attempt["status"] != "IN_PROGRESS":
                return False, None, None, f"Attempt is in '{attempt['status']}' state; only active in-progress attempts can be autosaved."

            now = datetime.now()
            expires_at = attempt["expires_at"]
            if isinstance(expires_at, str):
                try:
                    expires_at = datetime.fromisoformat(expires_at)
                except Exception:
                    expires_at = now

            if now > expires_at:
                cursor.execute("""
                    UPDATE assessment_attempts
                    SET status = 'EXPIRED', score = NULL, passed = 0, updated_at = NOW()
                    WHERE attempt_id = %s
                """, (attempt_id,))
                conn.commit()
                return False, None, None, "This assessment attempt has expired."

            curr_ver = int(attempt.get("answers_version") or 0)
            if incoming_version is not None and int(incoming_version) < curr_ver:
                # Stale autosave request, ignore and return current state without overwriting newer answers
                last_saved = attempt.get("last_saved_at")
                last_saved_str = last_saved.isoformat() if last_saved and hasattr(last_saved, "isoformat") else str(last_saved)
                return True, curr_ver, last_saved_str, "Stale autosave request ignored; newer revision already persisted."

            if not isinstance(answers, dict):
                return False, None, None, "Answers must be a JSON object mapping question IDs to selected option IDs."

            # Merge with existing draft answers if present
            existing_answers = attempt.get("answers_json")
            if isinstance(existing_answers, str):
                try:
                    existing_answers = json.loads(existing_answers)
                except Exception:
                    existing_answers = {}
            elif not isinstance(existing_answers, dict):
                existing_answers = {}

            merged_answers = dict(existing_answers)
            for k, v in answers.items():
                merged_answers[str(k)] = v

            next_ver = curr_ver + 1
            if incoming_version is not None and int(incoming_version) >= curr_ver:
                next_ver = int(incoming_version) + 1

            cursor.execute("""
                UPDATE assessment_attempts
                SET answers_json = %s,
                    answers_version = %s,
                    last_saved_at = NOW(),
                    updated_at = NOW()
                WHERE attempt_id = %s
            """, (json.dumps(merged_answers), next_ver, attempt_id))
            conn.commit()

            cursor.execute("SELECT last_saved_at FROM assessment_attempts WHERE attempt_id = %s", (attempt_id,))
            saved_row = cursor.fetchone()
            saved_dt = saved_row["last_saved_at"] if saved_row else now
            saved_str = saved_dt.isoformat() if saved_dt and hasattr(saved_dt, "isoformat") else str(saved_dt)

            return True, next_ver, saved_str, None
    except Exception as e:
        conn.rollback()
        return False, None, None, str(e)
    finally:
        conn.close()


def abandon_assessment_attempt(attempt_id, agent_id, reason="Candidate abandoned assessment"):
    """
    Explicitly forfeit and abandon an active in-progress assessment attempt.
    Status transitions from IN_PROGRESS to ABANDONED.
    Preserves question snapshot and draft answers; records audit log event.
    Counts towards attempt limits to prevent item harvesting.
    """
    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable.")
    try:
        with conn.cursor() as cursor:
            cursor.execute("SELECT * FROM assessment_attempts WHERE attempt_id = %s LIMIT 1", (attempt_id,))
            att = cursor.fetchone()
            if not att:
                return False, "Assessment attempt not found."
            if att["agent_id"] != agent_id:
                return False, "Unauthorized: attempt belongs to another agent."
            if att["status"] != "IN_PROGRESS":
                return False, f"Attempt is in '{att['status']}' state; only active in-progress attempts can be abandoned."

            cursor.execute("""
                UPDATE assessment_attempts
                SET status = 'ABANDONED',
                    closure_reason = %s,
                    updated_at = NOW()
                WHERE attempt_id = %s
            """, (reason, attempt_id))

            cursor.execute("""
                INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                VALUES (%s, 'ASSESSMENT_ATTEMPT_ABANDONED', 'assessment_attempts', %s, %s, NOW())
            """, (agent_id, attempt_id, json.dumps({
                "attempt_id": attempt_id,
                "topic_id": att.get("topic_id"),
                "exam_id": att.get("exam_id"),
                "reason": reason
            })))
            conn.commit()
            return True, None
    finally:
        conn.close()


def admin_override_assessment_attempt(admin_user_id, agent_id, topic_id, action, reason, attempt_id=None):
    """
    Workforce Officer administrative exception process.
    Supported actions:
      - 'GRANT_EXTRA_ATTEMPT': Grants +1 attempt exception recorded in audit_logs.
      - 'REOPEN_ATTEMPT': Reopens an expired/closed attempt for 30 minutes with audit reason.
      - 'CANCEL_ATTEMPT': Marks an attempt CANCELLED so it does NOT count against candidate quota.
    """
    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable.")
    try:
        with conn.cursor() as cursor:
            if action == 'GRANT_EXTRA_ATTEMPT':
                cursor.execute("""
                    INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                    VALUES (%s, 'ATTEMPT_LIMIT_OVERRIDE_GRANTED', 'agents', %s, %s, NOW())
                """, (admin_user_id, agent_id, json.dumps({
                    "agent_id": agent_id,
                    "topic_id": topic_id,
                    "action": action,
                    "reason": reason,
                    "granted_by_user_id": admin_user_id
                })))
                conn.commit()
                return True, f"Extra attempt successfully granted for agent {agent_id} on topic {topic_id}."

            elif action == 'REOPEN_ATTEMPT':
                if not attempt_id:
                    cursor.execute("""
                        SELECT attempt_id FROM assessment_attempts
                        WHERE agent_id = %s AND (topic_id = %s OR exam_id = %s) AND status IN ('EXPIRED', 'CLOSED', 'ABANDONED')
                        ORDER BY started_at DESC LIMIT 1
                    """, (agent_id, topic_id, topic_id))
                    row = cursor.fetchone()
                    if not row:
                        return False, "No expired, closed, or abandoned attempt found to reopen."
                    attempt_id = row["attempt_id"]

                cursor.execute("""
                    UPDATE assessment_attempts
                    SET status = 'IN_PROGRESS',
                        expires_at = DATE_ADD(NOW(), INTERVAL 30 MINUTE),
                        closure_reason = %s,
                        updated_at = NOW()
                    WHERE attempt_id = %s
                """, (f"Reopened by Admin {admin_user_id}: {reason}", attempt_id))

                cursor.execute("""
                    INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                    VALUES (%s, 'ATTEMPT_REOPENED_BY_ADMIN', 'assessment_attempts', %s, %s, NOW())
                """, (admin_user_id, attempt_id, json.dumps({
                    "attempt_id": attempt_id,
                    "agent_id": agent_id,
                    "topic_id": topic_id,
                    "reason": reason,
                    "reopened_by": admin_user_id
                })))
                conn.commit()
                return True, f"Attempt {attempt_id} successfully reopened for 30 minutes."

            elif action == 'CANCEL_ATTEMPT':
                if not attempt_id:
                    return False, "attempt_id is required to cancel an attempt."

                cursor.execute("""
                    UPDATE assessment_attempts
                    SET status = 'CANCELLED',
                        closure_reason = %s,
                        updated_at = NOW()
                    WHERE attempt_id = %s
                """, (f"Cancelled by Admin {admin_user_id}: {reason}", attempt_id))

                cursor.execute("""
                    INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                    VALUES (%s, 'ATTEMPT_CANCELLED_BY_ADMIN', 'assessment_attempts', %s, %s, NOW())
                """, (admin_user_id, attempt_id, json.dumps({
                    "attempt_id": attempt_id,
                    "agent_id": agent_id,
                    "reason": reason,
                    "cancelled_by": admin_user_id
                })))
                conn.commit()
                return True, f"Attempt {attempt_id} marked as CANCELLED (exempt from quota)."

            else:
                return False, f"Unknown override action: '{action}'."
    finally:
        conn.close()


def expire_stale_assessment_attempts():
    """
    Authoritative background sweep for expired in-progress attempts.
    Updates status to 'EXPIRED', score=NULL, passed=0, closure_reason='Attempt window expired'.
    Preserves all saved draft answers and question snapshots.
    Returns count of expired attempts.
    """
    conn = get_mysql_connection()
    if not conn:
        return 0
    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                UPDATE assessment_attempts
                SET status = 'EXPIRED',
                    score = NULL,
                    passed = 0,
                    closure_reason = 'Attempt window expired',
                    updated_at = NOW()
                WHERE status = 'IN_PROGRESS' AND expires_at < NOW()
            """)
            affected = cursor.rowcount
            conn.commit()
            return affected
    finally:
        conn.close()


def get_agent_assessment_history(agent_id, topic_id=None):
    """
    Retrieve full historical audit trail of assessment attempts for an agent,
    including SUBMITTED, EXPIRED, ABANDONED, and CANCELLED attempts.
    """
    conn = get_mysql_connection()
    if not conn:
        return []
    try:
        with conn.cursor() as cursor:
            query = """
                SELECT 
                    att.attempt_id,
                    att.attempt_uuid,
                    att.agent_id,
                    att.exam_id,
                    att.topic_id,
                    top.topic_name,
                    att.task_id,
                    att.attempt_number,
                    att.status,
                    att.started_at,
                    att.expires_at,
                    att.submitted_at,
                    att.score,
                    att.passed,
                    att.answers_version,
                    att.last_saved_at,
                    att.closure_reason,
                    att.created_at,
                    att.updated_at
                FROM assessment_attempts att
                LEFT JOIN assessment_topics top ON att.topic_id = top.topic_id
                WHERE att.agent_id = %s
            """
            params = [agent_id]
            if topic_id:
                query += " AND att.topic_id = %s"
                params.append(topic_id)
            query += " ORDER BY att.started_at DESC, att.attempt_id DESC"
            cursor.execute(query, tuple(params))
            return [serialize_sql_row(r) for r in cursor.fetchall()]
    finally:
        conn.close()


def finalize_assessment_attempt(attempt_id, score, passed, answers_json, subscores_json, model_version, exam_result_id, prediction_id, decision_details, cursor=None):
    """
    Mark an assessment attempt as SUBMITTED with recorded scores and linked predictions.
    Supports sharing an active cursor/transaction to prevent deadlock.
    """
    def _execute_update(cur):
        cur.execute("""
            UPDATE assessment_attempts
            SET status = 'SUBMITTED',
                score = %s,
                passed = %s,
                answers_json = %s,
                subscores_json = %s,
                model_version = %s,
                exam_result_id = %s,
                prediction_id = %s,
                decision_details = %s,
                submitted_at = NOW(),
                updated_at = NOW()
            WHERE attempt_id = %s
        """, (
            score, 
            1 if passed else 0, 
            json.dumps(answers_json) if isinstance(answers_json, (dict, list)) else answers_json,
            json.dumps(subscores_json) if isinstance(subscores_json, (dict, list)) else subscores_json,
            model_version,
            exam_result_id,
            prediction_id,
            json.dumps(decision_details) if isinstance(decision_details, (dict, list)) else decision_details,
            attempt_id
        ))
        if exam_result_id:
            cur.execute("UPDATE exam_results SET attempt_id = %s WHERE exam_result_id = %s", (attempt_id, exam_result_id))
        return True

    if cursor is not None:
        return _execute_update(cursor)

    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable. Cannot finalize assessment attempt.")

    try:
        with conn.cursor() as cur:
            res = _execute_update(cur)
        conn.commit()
        return res
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def save_agent_assessment(user_id, assessment_data, competency_level, confidence, prediction_data=None, exam_id=None, task_id=None, attempt_id=None, cursor=None):
    """
    Save agent assessment result, model prediction, and corresponding audit event transactionally into MySQL.
    Rolls back on failure and raises RuntimeError if persistence fails.
    Preserves historical attempts by incrementing attempt_number for each retake.
    Supports sharing an active cursor/transaction to prevent deadlock.
    """
    def _do_save(cur):
        # 1. Resolve agent_id strictly from server-side user_id
        cur.execute("SELECT agent_id FROM agents WHERE user_id = %s LIMIT 1", (user_id,))
        agent_row = cur.fetchone()
        if not agent_row:
            raise ValueError(f"No agent profile found for user_id {user_id}. Assessment cannot be associated.")
        agent_id = agent_row["agent_id"]

        # 2. Seed or retrieve required exam and model reference records
        default_exam_id, model_id = get_or_create_reference_records(cur)
        active_exam_id = int(exam_id) if exam_id else default_exam_id

        # 3. Determine attempt number (strictly incremented to preserve history)
        cur.execute("""
            SELECT COALESCE(MAX(attempt_number), 0) + 1 AS next_attempt
            FROM (
                SELECT attempt_number FROM exam_results WHERE agent_id = %s AND exam_id = %s
                UNION ALL
                SELECT attempt_number FROM assessment_attempts WHERE agent_id = %s AND exam_id = %s
            ) AS combined
        """, (agent_id, active_exam_id, agent_id, active_exam_id))
        attempt_row = cur.fetchone()
        attempt_number = attempt_row["next_attempt"] if attempt_row else 1

        # 4. Extract assessment score and determine pass status
        raw_score = float(assessment_data.get("attempt_score") if assessment_data.get("attempt_score") is not None else assessment_data.get("assessment_score", 0.0))
        score = max(0.0, min(100.0, raw_score))  # satisfies chk_exam_result_score
        cur.execute("SELECT passing_score FROM exams WHERE exam_id = %s", (active_exam_id,))
        ex_row = cur.fetchone()
        if not ex_row:
            raise ValueError(f"Exam {active_exam_id} not found.")
        raw_passing = ex_row.get("passing_score")
        if raw_passing is None:
            raise ValueError(f"Exam {active_exam_id} has no configured passing score.")
        try:
            passing_score = float(raw_passing)
            if passing_score < 0.0 or passing_score > 100.0 or math.isnan(passing_score):
                raise ValueError(f"Passing score {passing_score} out of valid range [0, 100].")
        except (ValueError, TypeError) as pe:
            raise ValueError(f"Exam {active_exam_id} has an invalid passing score configuration ({raw_passing}): {pe}")

        passed = 1 if round(score, 2) >= round(passing_score, 2) else 0

        # 5. Insert into exam_results (including attempt_id if provided)
        cur.execute("""
            INSERT INTO exam_results (attempt_id, exam_id, agent_id, assessment_score, passed, attempt_number, completed_at)
            VALUES (%s, %s, %s, %s, %s, %s, NOW())
        """, (attempt_id, active_exam_id, agent_id, score, passed, attempt_number))
        exam_result_id = cur.lastrowid

        # 6. Map decision to binary enum ('ELIGIBLE' or 'NOT_ELIGIBLE')
        decision = str(prediction_data.get("decision", "0")) if prediction_data else "0"
        prediction_label = str(prediction_data.get("prediction", "")) if prediction_data else ""
        
        if competency_level in ("ELIGIBLE", "Eligible") or prediction_label == "Eligible" or decision == "1":
            predicted_enum = "ELIGIBLE"
        elif competency_level in ("NOT_ELIGIBLE", "Not Eligible") or prediction_label == "Not Eligible" or decision == "0":
            predicted_enum = "NOT_ELIGIBLE"
        elif competency_level:
            predicted_enum = COMPETENCY_LABEL_TO_ENUM.get(competency_level, "NOT_ELIGIBLE")
        else:
            predicted_enum = DECISION_TO_ENUM.get(decision, "NOT_ELIGIBLE")

        # Validate confidence (decimal 6,4, value between 0 and 1)
        raw_conf = float(confidence) if confidence is not None else 0.0
        conf_val = raw_conf / 100.0 if raw_conf > 1.0 else raw_conf
        conf_val = max(0.0, min(1.0, conf_val))

        # 7. Insert into ml_predictions
        cur.execute("""
            INSERT INTO ml_predictions (agent_id, model_id, exam_result_id, predicted_competency, confidence, predicted_at)
            VALUES (%s, %s, %s, %s, %s, NOW())
        """, (agent_id, model_id, exam_result_id, predicted_enum, conf_val))
        prediction_id = cur.lastrowid

        # 7b. Link attempt with exam_result and prediction if attempt_id supplied
        if attempt_id:
            cur.execute("""
                UPDATE assessment_attempts
                SET exam_result_id = %s, prediction_id = %s
                WHERE attempt_id = %s
            """, (exam_result_id, prediction_id, attempt_id))

        # 8. Update agent experience_months if provided
        exp_months = int(float(assessment_data.get("previous_experience_months", 0)))
        if exp_months > 0:
            cur.execute("""
                UPDATE agents SET experience_months = %s, updated_at = NOW()
                WHERE agent_id = %s
            """, (exp_months, agent_id))

        # 9. If task_id provided, record in eligibility_evaluations and eligibility_checks
        eval_id = None
        if task_id:
            # Deterministic evaluation: eligibility is governed strictly by exam pass status
            eligibility_status = "ELIGIBLE" if passed else "NOT_ELIGIBLE"
            review_status = "NOT_REQUIRED"
            explanation = f"Evaluated deterministically: {'PASSED' if passed else 'FAILED'} assessment with score {score:.1f}% on Exam {active_exam_id}."

            cur.execute("""
                INSERT INTO eligibility_evaluations 
                (agent_id, task_id, prediction_id, eligibility_status, explanation, review_status, evaluated_at)
                VALUES (%s, %s, %s, %s, %s, %s, NOW())
            """, (agent_id, task_id, prediction_id, eligibility_status, explanation, review_status))
            eval_id = cur.lastrowid

            cur.execute("""
                INSERT INTO eligibility_checks (evaluation_id, requirement_type, expected_value, actual_value, passed, failure_reason)
                VALUES 
                (%s, 'EXAM', %s, %s, %s, %s),
                (%s, 'COMPETENCY', 'ELIGIBLE', %s, %s, %s)
            """, (
                eval_id, f"Passing Score >= {passing_score:.1f}%", f"{score:.1f}%", passed, None if passed else "Assessment score below passing threshold",
                eval_id, "ELIGIBLE" if passed else "NOT_ELIGIBLE", 1 if passed else 0, None if passed else "Assessment score below passing threshold"
            ))

        # 10. Insert audit log event with full assessment payload
        audit_payload = {
            "exam_id": active_exam_id,
            "task_id": task_id,
            "attempt_id": attempt_id,
            "assessment_data": assessment_data,
            "prediction_data": prediction_data,
            "attempt_number": attempt_number,
            "score": score,
            "decision": decision,
            "competency_level": competency_level
        }
        cur.execute("""
            INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
            VALUES (%s, 'ASSESSMENT_COMPLETED', 'ml_predictions', %s, %s, NOW())
        """, (user_id, prediction_id, json.dumps(audit_payload)))

        return {
            "user_id": user_id,
            "agent_id": agent_id,
            "attempt_number": attempt_number,
            "exam_result_id": exam_result_id,
            "prediction_id": prediction_id,
            "evaluation_id": eval_id,
            "competency_level": competency_level,
            "confidence": conf_val,
            "assessment": assessment_data,
            "prediction_data": prediction_data
        }

    if cursor is not None:
        return _do_save(cursor)

    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database connection unavailable. Cannot persist assessment.")

    try:
        with conn.cursor() as cur:
            res = _do_save(cur)
        conn.commit()
        logger.info(f"Persisted assessment attempt for user {user_id}")
        return res
    except Exception as e:
        conn.rollback()
        logger.error(f"Failed to persist assessment for user {user_id}: {e}")
        raise RuntimeError(f"Database persistence failure: {str(e)}")
    finally:
        conn.close()

def reset_agent_assessment(user_id):
    """
    Safe, non-destructive assessment reset for testing/demo purposes.
    Inserts an ASSESSMENT_RESET_REQUESTED audit event with highest attempt_id.
    Closes any lingering IN_PROGRESS attempts so the agent can start fresh.
    Historical exam_results and ml_predictions are strictly preserved.
    """
    conn = get_mysql_connection()
    if not conn:
        return False

    try:
        with conn.cursor() as cursor:
            cursor.execute("SELECT agent_id FROM agents WHERE user_id = %s LIMIT 1", (user_id,))
            agent_row = cursor.fetchone()
            agent_id = agent_row["agent_id"] if agent_row else None

            max_attempt_id = 0
            if agent_id:
                cursor.execute("SELECT COALESCE(MAX(attempt_id), 0) AS max_att FROM assessment_attempts WHERE agent_id = %s", (agent_id,))
                max_row = cursor.fetchone()
                if max_row:
                    max_attempt_id = int(max_row["max_att"])

                # Mark lingering in-progress attempts as closed
                cursor.execute("""
                    UPDATE assessment_attempts SET status = 'CLOSED', updated_at = NOW()
                    WHERE agent_id = %s AND status = 'IN_PROGRESS'
                """, (agent_id,))

            cursor.execute("""
                INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                VALUES (%s, 'ASSESSMENT_RESET_REQUESTED', 'assessment_attempts', %s, 
                        'Safe demo reset requested. Historical attempts preserved.', NOW())
            """, (user_id, max_attempt_id))
        conn.commit()
        return True
    except Exception as e:
        conn.rollback()
        logger.error(f"Error logging assessment reset in MySQL: {e}")
        return False
    finally:
        conn.close()


def get_agent_tasks_with_eligibility(user_id, include_task_id=None):
    """
    Retrieve all active tasks (plus optional `include_task_id` if non-DRAFT) with
    independently evaluated deterministic requirements and full structured specifications
    for the authenticated agent based on genuine database records.
    Internal Stage 2 ML suitability outputs are strictly omitted for Agents.
    """
    conn = get_mysql_connection()
    if not conn:
        return []

    try:
        with conn.cursor() as cursor:
            # 1. Agent Record
            cursor.execute("""
                SELECT agent_id, experience_months, availability_status, status
                FROM agents WHERE user_id = %s LIMIT 1
            """, (user_id,))
            agent = cursor.fetchone()
            if not agent:
                return []
            agent_id = agent["agent_id"]
            agent_exp_months = _compute_verified_experience_months(cursor, agent_id, agent["experience_months"] or 0)
            agent_status = agent["status"]

            # 2. Check for non-destructive reset using auto-increment log_id
            cursor.execute("""
                SELECT log_id, created_at FROM audit_logs 
                WHERE user_id = %s AND action = 'ASSESSMENT_RESET_REQUESTED'
                ORDER BY log_id DESC LIMIT 1
            """, (user_id,))
            reset_row = cursor.fetchone()
            reset_log_id = reset_row["log_id"] if reset_row else None

            cursor.execute("""
                SELECT log_id FROM audit_logs
                WHERE user_id = %s AND action = 'ASSESSMENT_COMPLETED'
                ORDER BY log_id DESC LIMIT 1
            """, (user_id,))
            completed_row = cursor.fetchone()
            completed_log_id = completed_row["log_id"] if completed_row else None

            is_reset = bool(reset_log_id and (not completed_log_id or reset_log_id > completed_log_id))

            # 3. Retrieve latest completed assessment and prediction
            cursor.execute("""
                SELECT 
                    mp.prediction_id,
                    mp.predicted_competency,
                    mp.confidence,
                    mp.predicted_at,
                    er.exam_result_id,
                    er.exam_id,
                    er.assessment_score,
                    er.passed,
                    er.completed_at
                FROM ml_predictions mp
                JOIN exam_results er ON er.exam_result_id = mp.exam_result_id
                WHERE mp.agent_id = %s
                ORDER BY mp.predicted_at DESC, mp.prediction_id DESC
                LIMIT 1
            """, (agent_id,))
            pred_row = cursor.fetchone()

            has_assessed = False
            agent_comp_enum = None
            agent_comp_label = "Not Yet Assessed"
            agent_decision = "Not Yet Evaluated"

            if pred_row and not is_reset:
                has_assessed = True
                agent_comp_enum = pred_row["predicted_competency"]
                agent_comp_label = COMPETENCY_ENUM_TO_LABEL.get(agent_comp_enum, "Competent")
                decision_info = ENUM_TO_DECISION.get(agent_comp_enum, {"label": "Eligible"})
                agent_decision = decision_info.get("label", "Eligible")

            # 3b. Query distinct passed exams and latest exam results for this agent
            cursor.execute("""
                SELECT DISTINCT exam_id 
                FROM exam_results 
                WHERE agent_id = %s AND passed = 1
            """, (agent_id,))
            passed_exam_ids = {r["exam_id"] for r in cursor.fetchall()}

            cursor.execute("""
                SELECT er.exam_id, er.assessment_score, er.passed, er.completed_at
                FROM exam_results er
                INNER JOIN (
                    SELECT exam_id, MAX(exam_result_id) AS max_id
                    FROM exam_results
                    WHERE agent_id = %s
                    GROUP BY exam_id
                ) latest ON er.exam_result_id = latest.max_id
            """, (agent_id,))
            latest_exam_results = {r["exam_id"]: r for r in cursor.fetchall()}

            # 4. Agent's active, pending, and rejected certifications
            cursor.execute("""
                SELECT ac.certification_id, c.certification_name, c.category_id, ac.status, ac.expiry_date
                FROM agent_certifications ac
                JOIN certifications c ON ac.certification_id = c.certification_id
                WHERE ac.agent_id = %s AND ac.status IN ('ACTIVE', 'VERIFIED') AND (ac.expiry_date IS NULL OR ac.expiry_date >= CURDATE())
            """, (agent_id,))
            cert_rows_active = cursor.fetchall()
            active_certs = {r["certification_id"]: r["certification_name"] for r in cert_rows_active}
            verified_cert_cat_ids = {r["category_id"] for r in cert_rows_active if r.get("category_id") is not None}

            # 4b. Agent's declared skills & category specialisations (advisory matching only)
            cursor.execute("SELECT category_id FROM agent_categories WHERE agent_id = %s", (agent_id,))
            agent_category_ids = {r["category_id"] for r in cursor.fetchall()}

            cursor.execute("""
                SELECT s.skill_name
                FROM agent_skills ags
                JOIN skills s ON ags.skill_id = s.skill_id
                WHERE ags.agent_id = %s
            """, (agent_id,))
            agent_skill_names_lower = {str(r["skill_name"]).strip().lower() for r in cursor.fetchall() if r.get("skill_name")}

            cursor.execute("""
                SELECT DISTINCT top.category_id
                FROM agent_topic_results atr
                JOIN assessment_topics top ON atr.topic_id = top.topic_id
                WHERE atr.agent_id = %s AND atr.passed = 1
            """, (agent_id,))
            passed_topic_cat_ids = {r["category_id"] for r in cursor.fetchall() if r.get("category_id") is not None}

            cursor.execute("""
                SELECT ac.certification_id, c.certification_name
                FROM agent_certifications ac
                JOIN certifications c ON ac.certification_id = c.certification_id
                WHERE ac.agent_id = %s AND ac.status = 'PENDING'
            """, (agent_id,))
            pending_certs = {r["certification_id"]: r["certification_name"] for r in cursor.fetchall()}

            cursor.execute("""
                SELECT ac.certification_id, c.certification_name
                FROM agent_certifications ac
                JOIN certifications c ON ac.certification_id = c.certification_id
                WHERE ac.agent_id = %s AND ac.status = 'REJECTED'
            """, (agent_id,))
            rejected_certs = {r["certification_id"]: r["certification_name"] for r in cursor.fetchall()}

            # 4c. Work experience verification summary for granular status classification
            cursor.execute("""
                SELECT verification_status, COUNT(*) AS cnt
                FROM agent_experience
                WHERE agent_id = %s
                GROUP BY verification_status
            """, (agent_id,))
            exp_status_counts = {r["verification_status"]: int(r["cnt"] or 0) for r in cursor.fetchall()}
            exp_verified_cnt = exp_status_counts.get("VERIFIED", 0)
            exp_pending_cnt = exp_status_counts.get("PENDING", 0)
            exp_rejected_cnt = exp_status_counts.get("REJECTED", 0)

            # 5. Agent's existing task applications, confirmed assignments & task staffing counts
            cursor.execute("""
                SELECT application_id, task_id, status, applied_at, notes
                FROM task_applications
                WHERE agent_id = %s
            """, (agent_id,))
            applications = {r["task_id"]: r for r in cursor.fetchall()}

            cursor.execute("""
                SELECT assignment_id, application_id, task_id, assignment_status,
                       assigned_at, start_date, end_date
                FROM task_assignments
                WHERE agent_id = %s AND assignment_status = 'ASSIGNED'
                ORDER BY assignment_id DESC
            """, (agent_id,))
            active_assignments_by_task = {}
            for asg in cursor.fetchall():
                active_assignments_by_task.setdefault(asg["task_id"], asg)

            cursor.execute("""
                SELECT task_id, COUNT(*) AS assigned_count
                FROM task_assignments
                WHERE assignment_status = 'ASSIGNED'
                GROUP BY task_id
            """)
            assigned_counts_by_task = {r["task_id"]: int(r["assigned_count"] or 0) for r in cursor.fetchall()}

            # 5b. Query passed/latest topic results & in-progress attempts for this agent
            passed_topic_ids = set()
            latest_topic_results = {}
            reset_time = reset_row["created_at"] if reset_row else None
            if not is_reset:
                cursor.execute("""
                    SELECT DISTINCT topic_id
                    FROM agent_topic_results
                    WHERE agent_id = %s AND passed = 1
                    AND (%s IS NULL OR completed_at >= %s)
                """, (agent_id, reset_time, reset_time))
                passed_topic_ids = {r["topic_id"] for r in cursor.fetchall()}

                cursor.execute("""
                    SELECT atr.topic_id, atr.score, atr.passed, atr.completed_at
                    FROM agent_topic_results atr
                    INNER JOIN (
                        SELECT topic_id, MAX(result_id) AS max_id
                        FROM agent_topic_results
                        WHERE agent_id = %s AND (%s IS NULL OR completed_at >= %s)
                        GROUP BY topic_id
                    ) latest ON atr.result_id = latest.max_id
                """, (agent_id, reset_time, reset_time))
                latest_topic_results = {r["topic_id"]: r for r in cursor.fetchall()}

            cursor.execute("""
                SELECT DISTINCT topic_id
                FROM assessment_attempts
                WHERE agent_id = %s AND status = 'IN_PROGRESS' AND topic_id IS NOT NULL
            """, (agent_id,))
            in_progress_topic_ids = {r["topic_id"] for r in cursor.fetchall()}

            # Query attempt counts per topic for this agent (including EXPIRED and ABANDONED)
            cursor.execute("""
                SELECT topic_id, COUNT(*) as att_count
                FROM assessment_attempts
                WHERE agent_id = %s AND status IN ('SUBMITTED', 'EXPIRED', 'ABANDONED') AND topic_id IS NOT NULL
                GROUP BY topic_id
            """, (agent_id,))
            topic_attempt_counts = {r["topic_id"]: r["att_count"] for r in cursor.fetchall()}

            # Query any admin override allowances for this agent
            cursor.execute("""
                SELECT COUNT(*) as override_count FROM audit_logs
                WHERE entity_type = 'agents' AND entity_id = %s AND action = 'ATTEMPT_LIMIT_OVERRIDE_GRANTED'
            """, (agent_id,))
            ov_row = cursor.fetchone()
            agent_extra_attempts = int(ov_row["override_count"] or 0) if ov_row else 0

            # 5c. Query all task-to-topic requirements and multi-cert requirements
            task_topics_map = {}
            exam_topics_map = {}
            task_certs_map = {}
            try:
                cursor.execute("""
                    SELECT tc.task_id, tc.certification_id, c.certification_name
                    FROM task_certifications tc
                    JOIN certifications c ON tc.certification_id = c.certification_id
                    WHERE tc.is_mandatory = 1
                    ORDER BY tc.task_id, tc.certification_id
                """)
                for row in cursor.fetchall():
                    task_certs_map.setdefault(row["task_id"], []).append(row)
            except Exception as e:
                logger.warning(f"Could not load task_certifications: {e}")

            try:
                cursor.execute("""
                    SELECT 
                        tat.task_id, 
                        tat.topic_id, 
                        tat.is_mandatory,
                        top.topic_name,
                        top.description AS topic_description,
                        COALESCE(tat.passing_score, top.passing_score) AS topic_passing_score,
                        top.estimated_minutes,
                        top.max_attempts
                    FROM task_assessment_topics tat
                    JOIN assessment_topics top ON tat.topic_id = top.topic_id
                    WHERE top.status = 'ACTIVE'
                    ORDER BY tat.task_id, tat.topic_id
                """)
                for row in cursor.fetchall():
                    task_topics_map.setdefault(row["task_id"], []).append(row)
            except Exception as e:
                logger.warning(f"Could not load task_assessment_topics: {e}")

            try:
                cursor.execute("""
                    SELECT DISTINCT
                        eq.exam_id,
                        top.topic_id,
                        1 AS is_mandatory,
                        top.topic_name,
                        top.description AS topic_description,
                        top.passing_score AS topic_passing_score,
                        top.estimated_minutes
                    FROM exam_questions eq
                    JOIN assessment_topics top ON eq.topic_id = top.topic_id
                    WHERE top.status = 'ACTIVE'
                    ORDER BY eq.exam_id, top.topic_id
                """)
                for row in cursor.fetchall():
                    exam_topics_map.setdefault(row["exam_id"], []).append(row)
            except Exception as e:
                logger.warning(f"Could not load exam_topics_map: {e}")

            # 6. Retrieve all active tasks (plus optional include_task_id if non-DRAFT) and requirements
            if include_task_id is not None:
                cursor.execute("""
                    SELECT 
                        t.task_id,
                        t.category_id,
                        c.category_name,
                        t.task_name,
                        t.employer_name,
                        t.description,
                        t.role_purpose,
                        t.intended_outcome,
                        t.target_stakeholders,
                        t.responsibilities_json,
                        t.status,
                        t.work_arrangement,
                        t.location,
                        t.working_hours,
                        t.deliverables,
                        t.deliverables_json,
                        t.required_skills,
                        t.skills_specification_json,
                        t.tools_resources_json,
                        t.payment_type,
                        t.currency,
                        t.hourly_rate_min,
                        t.hourly_rate_max,
                        t.fixed_budget,
                        t.compensation_amount,
                        t.payment_terms,
                        t.payment_frequency,
                        t.positions_count,
                        t.application_deadline,
                        t.expected_duration,
                        t.start_date,
                        t.work_conditions,
                        t.exam_id,
                        ex.exam_name,
                        ex.passing_score AS exam_passing_score,
                        ex.description AS exam_description,
                        tr.requirement_id,
                        tr.minimum_competency,
                        tr.required_certification_id,
                        cert.certification_name AS required_certification_name,
                        tr.minimum_experience_months,
                        tr.exam_required
                    FROM tasks t
                    JOIN categories c ON t.category_id = c.category_id
                    LEFT JOIN exams ex ON t.exam_id = ex.exam_id
                    LEFT JOIN task_requirements tr ON t.task_id = tr.task_id
                    LEFT JOIN certifications cert ON tr.required_certification_id = cert.certification_id
                    WHERE (t.status = 'ACTIVE' OR (t.task_id = %s AND t.status != 'DRAFT'))
                    ORDER BY t.task_id ASC
                """, (include_task_id,))
            else:
                cursor.execute("""
                    SELECT 
                        t.task_id,
                        t.category_id,
                        c.category_name,
                        t.task_name,
                        t.employer_name,
                        t.description,
                        t.role_purpose,
                        t.intended_outcome,
                        t.target_stakeholders,
                        t.responsibilities_json,
                        t.status,
                        t.work_arrangement,
                        t.location,
                        t.working_hours,
                        t.deliverables,
                        t.deliverables_json,
                        t.required_skills,
                        t.skills_specification_json,
                        t.tools_resources_json,
                        t.payment_type,
                        t.currency,
                        t.hourly_rate_min,
                        t.hourly_rate_max,
                        t.fixed_budget,
                        t.compensation_amount,
                        t.payment_terms,
                        t.payment_frequency,
                        t.positions_count,
                        t.application_deadline,
                        t.expected_duration,
                        t.start_date,
                        t.work_conditions,
                        t.exam_id,
                        ex.exam_name,
                        ex.passing_score AS exam_passing_score,
                        ex.description AS exam_description,
                        tr.requirement_id,
                        tr.minimum_competency,
                        tr.required_certification_id,
                        cert.certification_name AS required_certification_name,
                        tr.minimum_experience_months,
                        tr.exam_required
                    FROM tasks t
                    JOIN categories c ON t.category_id = c.category_id
                    LEFT JOIN exams ex ON t.exam_id = ex.exam_id
                    LEFT JOIN task_requirements tr ON t.task_id = tr.task_id
                    LEFT JOIN certifications cert ON tr.required_certification_id = cert.certification_id
                    WHERE t.status = 'ACTIVE'
                    ORDER BY t.task_id ASC
                """)
            tasks = cursor.fetchall()

            result = []
            for t in tasks:
                t_id = t["task_id"]
                t_status = t.get("status") or "ACTIVE"
                req_cert_id = t["required_certification_id"]
                req_cert_name = t["required_certification_name"]
                min_comp = t["minimum_competency"] or "BASIC"
                min_exp = int(t["minimum_experience_months"] or 0)
                exam_req = bool(t["exam_required"])
                pos_count = int(t.get("positions_count") or 1)
                assigned_cnt = assigned_counts_by_task.get(t_id, 0)
                remaining_pos = max(0, pos_count - assigned_cnt)

                # Check 1: Mandatory Certifications (support multi-certifications via task_certifications)
                task_req_certs = task_certs_map.get(t_id, [])
                if not task_req_certs and req_cert_id is not None:
                    task_req_certs = [{"certification_id": req_cert_id, "certification_name": req_cert_name}]

                has_cert = True
                cert_pending = False
                cert_rejected = False
                missing_cert_names = []
                certification_checks = []
                for c_item in task_req_certs:
                    c_id = c_item["certification_id"]
                    c_name = c_item["certification_name"]
                    if c_id in active_certs:
                        certification_checks.append({
                            "certification_id": c_id,
                            "certification_name": c_name,
                            "status": "Verified",
                        })
                    else:
                        has_cert = False
                        missing_cert_names.append(c_name)
                        if c_id in pending_certs:
                            cert_pending = True
                            c_stat = "Pending Verification"
                        elif c_id in rejected_certs:
                            cert_rejected = True
                            c_stat = "Rejected"
                        else:
                            c_stat = "Missing"
                        certification_checks.append({
                            "certification_id": c_id,
                            "certification_name": c_name,
                            "status": c_stat,
                        })

                if not task_req_certs:
                    certification_status = "Not Required"
                elif has_cert:
                    certification_status = "Verified"
                elif cert_pending:
                    certification_status = "Pending Verification"
                elif cert_rejected:
                    certification_status = "Rejected"
                else:
                    certification_status = "Missing"

                # Check 2: Task Assessment Topics & Exams
                req_exam_id = t.get("exam_id")
                latest_res = latest_exam_results.get(req_exam_id) if req_exam_id else None
                exam_score = float(latest_res["assessment_score"]) if latest_res and latest_res.get("assessment_score") is not None else None

                configured_topics = task_topics_map.get(t_id, [])
                if not configured_topics and req_exam_id and exam_req:
                    configured_topics = exam_topics_map.get(req_exam_id, [])

                required_topics_details = []
                all_mandatory_topics_passed = True
                has_attempt_limit_reached = False
                any_topic_failed = False
                any_topic_in_progress = False

                if configured_topics:
                    for c_top in configured_topics:
                        top_id = c_top["topic_id"]
                        is_mand = bool(c_top["is_mandatory"])
                        top_passing = float(c_top["topic_passing_score"])
                        top_latest = latest_topic_results.get(top_id) if not is_reset else None
                        top_score = float(top_latest["score"]) if top_latest and top_latest.get("score") is not None else None
                        top_passed = (
                            top_latest is not None
                            and not is_reset
                            and (top_score is not None and top_score >= top_passing)
                        )

                        if top_passed:
                            top_status = "Passed"
                        elif top_latest and not top_passed:
                            top_status = "Failed"
                            if is_mand:
                                any_topic_failed = True
                        elif top_id in in_progress_topic_ids:
                            top_status = "In Progress"
                            if is_mand:
                                any_topic_in_progress = True
                        else:
                            top_status = "Not Started"

                        if is_mand and not top_passed:
                            all_mandatory_topics_passed = False

                        top_max = int(c_top.get("max_attempts") or 3) + agent_extra_attempts
                        top_attempts_used = topic_attempt_counts.get(top_id, 0)
                        if is_mand and not top_passed and top_attempts_used >= top_max:
                            has_attempt_limit_reached = True

                        required_topics_details.append({
                            "topic_id": top_id,
                            "topic_name": c_top["topic_name"],
                            "name": c_top["topic_name"],
                            "description": c_top["topic_description"],
                            "passing_score": top_passing,
                            "passing_threshold": top_passing,
                            "estimated_minutes": c_top["estimated_minutes"],
                            "max_attempts": top_max,
                            "attempts_used": top_attempts_used,
                            "is_mandatory": is_mand,
                            "status": top_status,
                            "score": top_score,
                            "latest_score": top_score
                        })

                if exam_req:
                    if configured_topics:
                        has_assessment_completed = all(top["score"] is not None for top in required_topics_details if top["is_mandatory"]) if required_topics_details else False
                        has_assessment = all_mandatory_topics_passed and bool(required_topics_details)
                    elif req_exam_id and not is_reset:
                        has_assessment_completed = latest_res is not None
                        req_passing_score = float(t["exam_passing_score"]) if t.get("exam_passing_score") is not None else 70.0
                        has_assessment = bool(
                            latest_res is not None 
                            and latest_res.get("passed") 
                            and exam_score is not None 
                            and exam_score >= req_passing_score
                        )
                    else:
                        has_assessment_completed = has_assessed
                        has_assessment = bool(pred_row and pred_row["passed"] and not is_reset)
                else:
                    has_assessment_completed = True
                    has_assessment = True

                if not exam_req:
                    exam_status = "Not Required"
                    assessment_status = "Not Required"
                elif has_assessment:
                    exam_status = "Passed"
                    assessment_status = "Passed"
                elif configured_topics:
                    passed_count = sum(1 for top in required_topics_details if top["status"] == "Passed")
                    if passed_count > 0:
                        exam_status = "Partially Completed"
                    elif any_topic_failed:
                        exam_status = "Failed"
                    elif any_topic_in_progress:
                        exam_status = "In Progress"
                    else:
                        exam_status = "Assessment Needed"

                    if any_topic_failed:
                        assessment_status = "Failed"
                    elif any_topic_in_progress:
                        assessment_status = "In Progress"
                    else:
                        assessment_status = "Not Started"
                elif latest_res:
                    exam_status = "Failed"
                    assessment_status = "Failed"
                else:
                    exam_status = "Not Started"
                    assessment_status = "Not Started"

                # Check 3: Competency / Deterministic Eligibility
                if not exam_req:
                    meets_comp = True
                elif has_assessed:
                    meets_comp = (agent_decision == "Eligible")
                else:
                    meets_comp = has_assessment

                # Check 4: Experience
                meets_exp = agent_exp_months >= min_exp
                experience_pending = (not meets_exp) and (exp_pending_cnt > 0)
                experience_rejected = (not meets_exp) and (not experience_pending) and (exp_rejected_cnt > 0) and (exp_verified_cnt == 0)
                if min_exp <= 0:
                    experience_status = "Not Required"
                elif meets_exp:
                    experience_status = "Verified"
                elif experience_pending:
                    experience_status = "Pending Verification"
                elif experience_rejected:
                    experience_status = "Rejected"
                else:
                    experience_status = "Insufficient"

                # Check 5: Application Status & State Precedence
                app = applications.get(t_id)
                app_status = app["status"] if app else "Not Applied"
                applied_at = app["applied_at"].isoformat() if app and hasattr(app["applied_at"], "isoformat") else (str(app["applied_at"]) if app else None)
                conf_assignment = active_assignments_by_task.get(t_id)
                has_confirmed_assignment = bool(conf_assignment and app_status == "Assigned")

                can_apply = False
                is_eligible = False
                blocking_reason = None

                if has_confirmed_assignment:
                    state = "Assigned"
                elif app_status == "Assigned":
                    # Prevent orphaned application status from masquerading as a confirmed assignment
                    state = "Shortlisted"
                elif app_status in ("Application Submitted", "Under Review", "Shortlisted", "Rejected", "Withdrawn"):
                    state = app_status
                elif t_status != "ACTIVE":
                    state = f"Task {t_status}"
                    blocking_reason = f"Task is currently {t_status} and not accepting new applications."
                elif remaining_pos <= 0:
                    state = "No Positions Available"
                    blocking_reason = "All required positions for this task have been filled."
                elif t.get("application_deadline") and (
                    (datetime.strptime(str(t["application_deadline"]).split("T")[0], "%Y-%m-%d").date() if isinstance(t["application_deadline"], str) else t["application_deadline"]) < datetime.now().date()
                ):
                    state = "Deadline Passed"
                    blocking_reason = f"Application deadline ({str(t['application_deadline']).split('T')[0]}) has passed."
                elif not has_cert:
                    missing_label = ", ".join(missing_cert_names) if missing_cert_names else (req_cert_name or "Required certification")
                    if cert_pending:
                        state = "Verification Pending"
                        blocking_reason = f"Required certification '{missing_label}' is pending review"
                    else:
                        state = "Certification Required"
                        blocking_reason = f"Mandatory certification required: {missing_label}"
                elif agent_status == "SUSPENDED":
                    state = "Verification Pending"
                    blocking_reason = "Agent account is awaiting administrative verification"
                elif not meets_exp:
                    state = f"Requires {min_exp} Months Exp"
                    blocking_reason = f"Agent has {agent_exp_months} months verified experience; task requires {min_exp} months"
                elif has_attempt_limit_reached:
                    state = "Attempt Limit Reached"
                    blocking_reason = "Maximum assessment attempts (3) reached for mandatory qualification topic. Contact workforce officer."
                elif not has_assessment_completed:
                    state = "Assessment Needed"
                    blocking_reason = "Not Eligible: Mandatory task assessment exam required"
                elif not has_assessment:
                    state = "Assessment Needed"
                    blocking_reason = "Not Eligible: Assessment passing score requirement not satisfied"
                elif has_cert and has_assessment and meets_exp and agent_status == "ACTIVE":
                    state = "Ready to Apply"
                    can_apply = True
                    is_eligible = True
                else:
                    state = "Prerequisites Unmet"
                    blocking_reason = "Task requirements not met"

                pay_type = t.get("payment_type") or "Fixed Budget"
                curr = t.get("currency") or "KES"
                h_min = t.get("hourly_rate_min")
                h_max = t.get("hourly_rate_max")
                f_bud = t.get("fixed_budget")
                comp_amt = t.get("compensation_amount")
                payout_str = _format_task_payout(pay_type, curr, h_min, h_max, f_bud, comp_amt)

                from backend.skills_and_docs import get_task_skills_map, compute_rule_based_task_match
                task_skills_list = get_task_skills_map(cursor, [t_id]).get(t_id, [])
                skill_names_for_match = [s["skill_name"] for s in task_skills_list] if task_skills_list else (
                    [s.strip() for s in str(t.get("required_skills") or "").split(",") if s.strip()]
                )
                relevance_match = compute_rule_based_task_match(
                    agent_category_ids,
                    agent_skill_names_lower,
                    verified_cert_cat_ids,
                    passed_topic_cat_ids,
                    t.get("category_id"),
                    t.get("category_name"),
                    skill_names_for_match,
                )

                spec_payload = _hydrate_task_specification(serialize_sql_row({
                    "employer_name": t.get("employer_name"),
                    "role_purpose": t.get("role_purpose"),
                    "intended_outcome": t.get("intended_outcome"),
                    "target_stakeholders": t.get("target_stakeholders"),
                    "responsibilities_json": t.get("responsibilities_json"),
                    "deliverables_json": t.get("deliverables_json"),
                    "skills_specification_json": t.get("skills_specification_json"),
                    "tools_resources_json": t.get("tools_resources_json"),
                    "working_hours": t.get("working_hours"),
                    "start_date": t.get("start_date"),
                    "work_conditions": t.get("work_conditions"),
                    "compensation_amount": comp_amt,
                    "payment_terms": t.get("payment_terms"),
                    "payment_frequency": t.get("payment_frequency"),
                }))

                result.append({
                    "task_id": t_id,
                    "category_id": t.get("category_id"),
                    "title": t["task_name"],
                    "task_name": t["task_name"],
                    "employer_name": spec_payload.get("employer_name"),
                    "category": t["category_name"],
                    "description": t["description"],
                    "role_purpose": spec_payload.get("role_purpose"),
                    "intended_outcome": spec_payload.get("intended_outcome"),
                    "target_stakeholders": spec_payload.get("target_stakeholders"),
                    "responsibilities": spec_payload.get("responsibilities", []),
                    "status": t_status,
                    "work_arrangement": t.get("work_arrangement") or "Remote",
                    "location": t.get("location"),
                    "working_hours": spec_payload.get("working_hours"),
                    "start_date": spec_payload.get("start_date"),
                    "work_conditions": spec_payload.get("work_conditions"),
                    "deliverables": t.get("deliverables"),
                    "deliverables_structured": spec_payload.get("deliverables_structured", []),
                    "required_skills": t.get("required_skills"),
                    "skills_specification": spec_payload.get("skills_specification", {"mandatory": [], "preferred": []}),
                    "tools_and_resources": spec_payload.get("tools_and_resources", []),
                    "task_skills": task_skills_list,
                    "relevance_match": relevance_match,
                    "payment_type": pay_type,
                    "currency": curr,
                    "hourly_rate_min": float(h_min) if h_min is not None else None,
                    "hourly_rate_max": float(h_max) if h_max is not None else None,
                    "fixed_budget": float(f_bud) if f_bud is not None else None,
                    "compensation_amount": spec_payload.get("compensation_amount"),
                    "payment_terms": spec_payload.get("payment_terms"),
                    "payment_frequency": spec_payload.get("payment_frequency"),
                    "positions_count": pos_count,
                    "assigned_count": assigned_cnt,
                    "remaining_positions": remaining_pos,
                    "application_deadline": str(t.get("application_deadline")) if t.get("application_deadline") else None,
                    "expected_duration": t.get("expected_duration"),
                    "exam_id": req_exam_id,
                    "exam_name": t.get("exam_name") or ("Diagnostic Assessment" if req_exam_id == 3 else "Sales Assessment"),
                    "exam_passing_score": float(t["exam_passing_score"]) if t.get("exam_passing_score") is not None else 70.0,
                    "exam_description": t.get("exam_description"),
                    "exam_status": exam_status,
                    "exam_score": exam_score,
                    "required_competency": COMPETENCY_ENUM_TO_LABEL.get(min_comp, min_comp),
                    "required_certification": ", ".join([c["certification_name"] for c in task_req_certs]) if task_req_certs else (req_cert_name or "None required"),
                    "required_certifications": [serialize_sql_row(c) for c in task_req_certs],
                    "minimum_experience_months": min_exp,
                    "exam_required": exam_req,
                    "required_topics": required_topics_details,
                    "topics_total": len(required_topics_details),
                    "topics_passed_count": sum(1 for top in required_topics_details if top["status"] == "Passed"),
                    "all_topics_passed": "Not Required" if not exam_req else (all_mandatory_topics_passed and bool(required_topics_details) if configured_topics else has_assessment),
                    "payout": payout_str,
                    "state": state,
                    "is_eligible": is_eligible,
                    "can_apply": can_apply,
                    "blocking_reason": blocking_reason,
                    "application_id": app["application_id"] if app else None,
                    "application_status": ("Shortlisted" if (app_status == "Assigned" and not has_confirmed_assignment) else app_status),
                    "applied_at": applied_at,
                    "has_confirmed_assignment": has_confirmed_assignment,
                    "assignment_id": conf_assignment["assignment_id"] if has_confirmed_assignment else None,
                    "assignment_status": conf_assignment["assignment_status"] if has_confirmed_assignment else None,
                    "assigned_at": (
                        conf_assignment["assigned_at"].isoformat()
                        if has_confirmed_assignment and hasattr(conf_assignment.get("assigned_at"), "isoformat")
                        else (str(conf_assignment.get("assigned_at")) if has_confirmed_assignment and conf_assignment.get("assigned_at") else None)
                    ),
                    "prerequisites": {
                        "certification_met": has_cert,
                        "certification_status": certification_status,
                        "certification_pending": cert_pending,
                        "certification_rejected": cert_rejected,
                        "certification_checks": certification_checks,
                        "assessment_met": has_assessment,
                        "assessment_status": assessment_status,
                        "competency_met": meets_comp,
                        "experience_met": meets_exp,
                        "experience_status": experience_status,
                        "experience_pending": experience_pending,
                        "experience_rejected": experience_rejected,
                        "agent_experience_months": agent_exp_months,
                        "evaluation_decision": agent_decision
                    }
                })

            return result
    except Exception as e:
        logger.error(f"Error fetching agent tasks with eligibility: {e}")
        return []
    finally:
        conn.close()


def apply_for_task(user_id, task_id, notes=None):
    """
    Submit task application after re-verifying all requirements server-side.
    Rejects application if mandatory certification, assessment, or competency is not met.
    Never trusts client-side assertions.
    """
    tasks = get_agent_tasks_with_eligibility(user_id)
    target = next((t for t in tasks if t["task_id"] == task_id), None)
    if not target:
        raise ValueError("Task not found or is no longer active.")

    if not target["can_apply"]:
        if target.get("application_status") and target["application_status"] != "Not Applied":
            raise ValueError(f"Cannot apply: An active application has already been submitted (Status: {target['application_status']}).")
        raise ValueError(f"Cannot apply: {target['blocking_reason'] or target['state']}")

    # Independent server-side prerequisite validation (Hard Prerequisites First)
    prereqs = target.get("prerequisites", {})
    if not prereqs.get("certification_met"):
        raise ValueError("Cannot apply: Required certification not verified.")
    if not prereqs.get("experience_met"):
        raise ValueError("Cannot apply: Minimum experience requirement not met.")
    if target.get("exam_required") and not prereqs.get("assessment_met"):
        raise ValueError("Cannot apply: Mandatory task assessment has not been passed with the required score.")
    if not prereqs.get("competency_met"):
        raise ValueError("Cannot apply: Agent competency requirement not met.")

    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database connection unavailable.")

    try:
        with conn.cursor() as cursor:
            cursor.execute("SELECT agent_id FROM agents WHERE user_id = %s LIMIT 1", (user_id,))
            agent_row = cursor.fetchone()
            if not agent_row:
                raise ValueError(f"Agent profile not found for user {user_id}")
            agent_id = agent_row["agent_id"]

            # Check if already applied
            cursor.execute("SELECT application_id, status FROM task_applications WHERE agent_id = %s AND task_id = %s", (agent_id, task_id))
            existing = cursor.fetchone()
            if existing:
                raise ValueError(f"Application already submitted (status: {existing['status']}).")

            cursor.execute("""
                INSERT INTO task_applications (agent_id, task_id, status, notes, applied_at)
                VALUES (%s, %s, 'Application Submitted', %s, NOW())
            """, (agent_id, task_id, notes))
            application_id = cursor.lastrowid

            # Log audit event
            cursor.execute("""
                INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                VALUES (%s, 'TASK_APPLICATION_SUBMITTED', 'task_applications', %s, %s, NOW())
            """, (user_id, application_id, json.dumps({
                "task_id": task_id,
                "task_name": target["title"],
                "status": "Application Submitted"
            })))

        conn.commit()
        return {
            "success": True,
            "application_id": application_id,
            "task_id": task_id,
            "status": "Application Submitted"
        }
    except Exception as e:
        conn.rollback()
        logger.error(f"Error applying for task {task_id}: {e}")
        raise
    finally:
        conn.close()


def get_agent_recent_activities(user_id):
    """
    Retrieve genuine historical activity records for the authenticated agent
    from audit_logs, exam_results, and task_applications.
    """
    conn = get_mysql_connection()
    if not conn:
        return []

    try:
        with conn.cursor() as cursor:
            cursor.execute("SELECT agent_id FROM agents WHERE user_id = %s LIMIT 1", (user_id,))
            agent_row = cursor.fetchone()
            agent_id = agent_row["agent_id"] if agent_row else None

            cursor.execute("""
                SELECT log_id, action, entity_type, entity_id, description, created_at
                FROM audit_logs
                WHERE user_id = %s
                ORDER BY created_at DESC
                LIMIT 10
            """, (user_id,))
            rows = cursor.fetchall()

            activities = []
            for r in rows:
                action = r["action"]
                ts = r["created_at"]
                time_str = ts.strftime("%b %d, %Y %H:%M") if hasattr(ts, "strftime") else str(ts)

                title = action
                is_pending = False

                if action == "ASSESSMENT_COMPLETED":
                    title = "Competency assessment completed"
                elif action == "ASSESSMENT_RESET_REQUESTED":
                    title = "Assessment state reset (Demo)"
                    is_pending = True
                elif action == "TASK_APPLICATION_SUBMITTED":
                    desc_data = {}
                    if r.get("description"):
                        try:
                            desc_data = json.loads(r["description"])
                        except Exception:
                            desc_data = {}
                    task_name = desc_data.get("task_name", "task")
                    title = f"Application submitted for {task_name}"
                elif action == "TASK_APPLICATION_STATUS_UPDATED":
                    title = "Task application status updated"
                else:
                    title = action.replace("_", " ").capitalize()

                activities.append({
                    "id": r["log_id"],
                    "action": action,
                    "title": title,
                    "time": time_str,
                    "timestamp": ts.isoformat() if hasattr(ts, "isoformat") else str(ts),
                    "isPending": is_pending
                })

            return activities
    except Exception as e:
        logger.error(f"Error fetching agent activities: {e}")
        return []
    finally:
        conn.close()

def find_user_by_credential(identifier):
    """
    Look up user by email in MySQL.
    Supports legacy 'admin@verifymesh.io' alias mapping to Robert Otieno (Workforce Officer).
    Returns (user_dict, None) on success.
    Returns (None, "DB_UNAVAILABLE") if connection fails.
    Returns (None, None) if not found.
    """
    if not identifier:
        return None, None
    conn = get_mysql_connection()
    if not conn:
        logger.error("MySQL connection unavailable in find_user_by_credential")
        return None, "DB_UNAVAILABLE"
    try:
        with conn.cursor() as cursor:
            clean_id = identifier.strip().lower()
            sql = """
                SELECT user_id as id, email, email as username, password_hash, auth_provider, full_name, role, is_active 
                FROM users 
                WHERE email = %s 
                   OR (email = 'robert.otieno@verifymesh.io' AND %s IN ('admin@verifymesh.io', 'admin@verifymesh.com'))
                LIMIT 1
            """
            cursor.execute(sql, (clean_id, clean_id))
            user = cursor.fetchone()
            return user, None
    except Exception as e:
        logger.error(f"Error querying MySQL in find_user_by_credential: {e}")
        return None, "DB_ERROR"
    finally:
        conn.close()

def find_user_by_id(user_id):
    """
    Look up user by primary key user_id in MySQL.
    Returns (user_dict, None) on success.
    Returns (None, "DB_UNAVAILABLE") if connection fails.
    Returns (None, "DB_ERROR") on query error.
    Returns (None, None) if not found.
    """
    if not user_id:
        return None, None
    conn = get_mysql_connection()
    if not conn:
        logger.error(f"MySQL connection unavailable in find_user_by_id({user_id})")
        return None, "DB_UNAVAILABLE"
    try:
        with conn.cursor() as cursor:
            sql = "SELECT user_id as id, email, email as username, full_name, role, is_active FROM users WHERE user_id = %s LIMIT 1"
            cursor.execute(sql, (int(user_id),))
            user = cursor.fetchone()
            if user:
                assessment_rec = get_agent_assessment(user["id"])
                user["assessment"] = assessment_rec.get("assessment") if assessment_rec else None
                user["competency_level"] = assessment_rec.get("competency_level") if assessment_rec else None
                user["confidence"] = assessment_rec.get("confidence") if assessment_rec else None
                return user, None
            return None, None
    except Exception as e:
        logger.error(f"Error querying MySQL in find_user_by_id: {e}")
        return None, "DB_ERROR"
    finally:
        conn.close()

def verify_credentials(identifier, password):
    """
    Authenticate user credentials against MySQL.
    Never uses in-memory or fallback administrator accounts.
    Returns (safe_user_dict, None) on success.
    Returns (None, error_string) on invalid credentials, inactive account, or DB failure.
    """
    if not identifier or not password:
        return None, "Both email/username and password are required."

    user, db_status = find_user_by_credential(identifier)
    if db_status in ("DB_UNAVAILABLE", "DB_ERROR"):
        return None, "Authentication service is currently unavailable. Please try again later."

    if not user:
        return None, "Invalid email/username or password."

    if not user.get("is_active", True):
        return None, "This account is inactive. Please contact your administrator."

    if not user.get("password_hash"):
        return None, "This account uses Google Sign-In. Please click 'Continue with Google' or use Forgot Password to set a password."

    if not check_password_hash(user["password_hash"], password):
        return None, "Invalid email/username or password."

    canonical_role = normalize_role(user["role"])
    assessment_rec = get_agent_assessment(user["id"])
    assessment = assessment_rec.get("assessment") if assessment_rec else user.get("assessment", None)
    competency_level = assessment_rec.get("competency_level") if assessment_rec else user.get("competency_level", None)
    confidence = assessment_rec.get("confidence") if assessment_rec else None

    safe_user = {
        "id": user["id"],
        "email": user["email"],
        "username": user["username"],
        "fullName": user["full_name"],
        "role": canonical_role,
        "assessment": assessment,
        "competency_level": competency_level,
        "confidence": confidence,
        "dashboardUrl": (
            "/platform-admin/dashboard" if canonical_role in ("Platform Administrator", "PLATFORM_ADMIN")
            else "/workforce/dashboard" if canonical_role in ("Administrator", "Workforce Officer", "ADMIN", "WORKFORCE_OFFICER")
            else "/dashboard"
        )
    }
    return safe_user, None

def create_agent_user(full_name, email, phone, password_hash, email_verified=True):
    conn = get_mysql_connection()
    if not conn:
        return False, "Database connection error"

    try:
        with conn.cursor() as cursor:
            email_lower = email.lower()
            cursor.execute("SELECT user_id FROM users WHERE email = %s", (email_lower,))
            if cursor.fetchone():
                return False, "An account with this email already exists."

            sql_user = """
                INSERT INTO users (email, password_hash, full_name, role, is_active, email_verified)
                VALUES (%s, %s, %s, 'AGENT', TRUE, %s)
            """
            cursor.execute(sql_user, (email_lower, password_hash, full_name, bool(email_verified)))
            user_id = cursor.lastrowid

            sql_agent = """
                INSERT INTO agents (user_id, phone, experience_months, availability_status, status)
                VALUES (%s, %s, 0, 'AVAILABLE', 'ACTIVE')
            """
            cursor.execute(sql_agent, (user_id, phone))

        conn.commit()
        return True, None
    except Exception as e:
        conn.rollback()
        logger.error(f"Error creating agent user: {e}")
        return False, "An error occurred during registration."
    finally:
        conn.close()

def find_or_create_google_user(email, full_name):
    """
    Authenticate or provision Google OAuth user in MySQL.
    Fails safely if MySQL is unavailable without in-memory fallback.
    """
    if not email:
        return None, "Email address is required."

    conn = get_mysql_connection()
    if not conn:
        logger.error("Database connection unavailable in find_or_create_google_user.")
        return None, "Authentication service is currently unavailable. Please try again later."

    try:
        with conn.cursor() as cursor:
            email_lower = email.lower()
            sql_check = "SELECT user_id as id, email, email as username, full_name, role, is_active, auth_provider FROM users WHERE email = %s LIMIT 1"
            cursor.execute(sql_check, (email_lower,))
            user = cursor.fetchone()
            if user:
                if not user.get("is_active", True):
                    return None, "This account is inactive. Please contact your administrator."
                if user.get("auth_provider") == "LOCAL":
                    cursor.execute("UPDATE users SET auth_provider = 'BOTH' WHERE user_id = %s", (user["id"],))
                    conn.commit()
                canonical_role = normalize_role(user["role"])
                return {
                    "id": user["id"],
                    "email": user["email"],
                    "username": user.get("username", user["email"]),
                    "fullName": user.get("full_name", full_name),
                    "role": canonical_role,
                    "dashboardUrl": (
            "/platform-admin/dashboard" if canonical_role in ("Platform Administrator", "PLATFORM_ADMIN")
            else "/workforce/dashboard" if canonical_role in ("Administrator", "Workforce Officer", "ADMIN", "WORKFORCE_OFFICER")
            else "/dashboard"
        )
                }, None

            # Provision new Google user in MySQL with auth_provider='GOOGLE' and NULL password_hash
            sql_user = """
                INSERT INTO users (email, password_hash, auth_provider, full_name, role, is_active, email_verified)
                VALUES (%s, NULL, 'GOOGLE', %s, 'AGENT', TRUE, TRUE)
            """
            cursor.execute(sql_user, (email_lower, full_name))
            user_id = cursor.lastrowid

            sql_agent = """
                INSERT INTO agents (user_id, phone, experience_months, availability_status, status)
                VALUES (%s, NULL, 0, 'AVAILABLE', 'ACTIVE')
            """
            cursor.execute(sql_agent, (user_id,))
            conn.commit()

            return {
                "id": user_id,
                "email": email_lower,
                "username": email_lower,
                "fullName": full_name,
                "role": "Agent",
                "dashboardUrl": "/agent/dashboard"
            }, None
    except Exception as e:
        conn.rollback()
        logger.error(f"Error authenticating Google user in MySQL: {e}")
        return None, "An error occurred while authenticating with Google."
    finally:
        conn.close()

def store_otp(email, code):
    """Store OTP code in MySQL database with 10-minute expiry."""
    conn = get_mysql_connection()
    if not conn:
        logger.error("MySQL connection unavailable when storing OTP.")
        return False

    try:
        with conn.cursor() as cursor:
            cursor.execute("DELETE FROM email_verifications WHERE email = %s", (email.lower(),))
            sql = """
                INSERT INTO email_verifications (email, code, expires_at, used)
                VALUES (%s, %s, %s, FALSE)
            """
            cursor.execute(sql, (email.lower(), code, datetime.now() + timedelta(minutes=10)))
            conn.commit()
            return True
    except Exception as e:
        conn.rollback()
        logger.error(f"Error storing OTP: {e}")
        return False
    finally:
        conn.close()

def verify_otp(email, code):
    """Verify OTP code against MySQL database."""
    conn = get_mysql_connection()
    if not conn:
        logger.error("MySQL connection unavailable when verifying OTP.")
        return False

    try:
        with conn.cursor() as cursor:
            sql = """
                SELECT id FROM email_verifications
                WHERE email = %s AND code = %s AND expires_at > NOW() AND used = FALSE
                LIMIT 1
            """
            cursor.execute(sql, (email.lower(), code))
            row = cursor.fetchone()
            if row:
                cursor.execute("UPDATE email_verifications SET used = TRUE WHERE id = %s", (row["id"],))
                conn.commit()
                return True
            return False
    except Exception as e:
        conn.rollback()
        logger.error(f"Error verifying OTP: {e}")
        return False
    finally:
        conn.close()


# =====================================================================
# ADMIN DASHBOARD DATABASE HELPERS
# =====================================================================

def serialize_sql_value(val):
    """Serialize MySQL Decimal, datetime, date, and timedelta values safely for JSON."""
    if isinstance(val, Decimal):
        return float(val)
    if isinstance(val, (datetime, date, timedelta)):
        return val.isoformat() if hasattr(val, "isoformat") else str(val)
    return val


def serialize_sql_row(row):
    """Serialize a dictionary row returned by DictCursor."""
    if not row or not isinstance(row, dict):
        return row
    return {k: serialize_sql_value(v) for k, v in row.items()}


def get_admin_overview_metrics():
    """Aggregate KPIs, active model info, and recent assessments for admin overview."""
    conn = get_mysql_connection()
    if not conn:
        logger.error("MySQL connection unavailable in get_admin_overview_metrics.")
        return None

    try:
        with conn.cursor() as cursor:
            # 1. Metric counts
            cursor.execute("""
                SELECT 
                    (SELECT COUNT(*) FROM agents) AS total_agents,
                    (SELECT COUNT(*) FROM agents WHERE status = 'ACTIVE') AS active_agents,
                    (SELECT COUNT(*) FROM tasks) AS total_tasks,
                    (SELECT COUNT(*) FROM tasks WHERE status = 'ACTIVE') AS active_tasks,
                    (SELECT COUNT(*) FROM exam_results) AS total_assessments,
                    (SELECT COUNT(*) FROM exam_results WHERE passed = 1) AS passed_assessments,
                    (SELECT COUNT(*) FROM eligibility_evaluations WHERE review_status = 'PENDING') AS pending_reviews,
                    (SELECT COUNT(*) FROM eligibility_evaluations WHERE review_status IN ('APPROVED', 'REJECTED')) AS completed_reviews,
                    (SELECT COUNT(*) FROM agent_certifications WHERE status = 'PENDING') AS pending_certifications,
                    (SELECT COUNT(*) FROM agent_experience WHERE verification_status = 'PENDING') AS pending_experiences,
                    (SELECT COUNT(*) FROM task_applications WHERE status IN ('Application Submitted', 'Under Review')) AS applications_under_review,
                    (SELECT COUNT(*) FROM task_applications) AS total_applications,
                    (SELECT COUNT(*) FROM task_applications WHERE status = 'Shortlisted') AS applications_shortlisted,
                    (SELECT COUNT(*) FROM task_applications WHERE status = 'Assigned') AS applications_assigned,
                    (SELECT COUNT(*) FROM task_applications WHERE status = 'Rejected') AS applications_rejected
            """)
            counts = serialize_sql_row(cursor.fetchone() or {})
            counts["pending_verifications"] = int(counts.get("pending_certifications") or 0) + int(counts.get("pending_experiences") or 0)

            # 2. Active Model Record
            cursor.execute("""
                SELECT model_id, model_name, model_version, algorithm, feature_set_version, accuracy, macro_f1, is_active, created_at
                FROM ml_models
                WHERE is_active = 1
                ORDER BY model_id DESC LIMIT 1
            """)
            active_model = serialize_sql_row(cursor.fetchone())

            # 3. Recent assessments
            cursor.execute("""
                SELECT 
                    er.exam_result_id,
                    er.agent_id,
                    u.full_name AS agent_name,
                    u.email AS agent_email,
                    er.assessment_score,
                    er.passed,
                    er.attempt_number,
                    er.completed_at,
                    mp.prediction_id,
                    mp.predicted_competency,
                    mp.confidence
                FROM exam_results er
                JOIN agents a ON er.agent_id = a.agent_id
                JOIN users u ON a.user_id = u.user_id
                LEFT JOIN ml_predictions mp ON er.exam_result_id = mp.exam_result_id
                ORDER BY er.completed_at DESC, er.exam_result_id DESC
                LIMIT 5
            """)
            recent_assessments = [serialize_sql_row(row) for row in cursor.fetchall()]

            counts["active_model"] = active_model
            counts["recent_assessments"] = recent_assessments
            return counts
    except Exception as e:
        logger.error(f"Error fetching admin overview metrics: {e}")
        return None
    finally:
        conn.close()


def get_admin_agents():
    """Retrieve agent directory with user profile data, total attempts, and latest prediction."""
    conn = get_mysql_connection()
    if not conn:
        return []

    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                SELECT 
                    a.agent_id,
                    a.user_id,
                    u.full_name,
                    u.email,
                    a.phone,
                    a.location,
                    a.education,
                    a.experience_months,
                    a.availability_status,
                    a.status,
                    u.created_at,
                    u.last_login_at,
                    latest_p.predicted_competency,
                    latest_p.confidence,
                    latest_p.predicted_at,
                    latest_er.assessment_score,
                    latest_er.attempt_number,
                    (SELECT COUNT(*) FROM exam_results WHERE agent_id = a.agent_id) AS total_attempts,
                    (SELECT COUNT(*) FROM agent_certifications WHERE agent_id = a.agent_id AND status = 'VERIFIED') AS verified_certifications_count,
                    (SELECT COUNT(*) FROM agent_experience WHERE agent_id = a.agent_id AND verification_status = 'VERIFIED') AS verified_experiences_count,
                    (SELECT COUNT(*) FROM agent_certifications WHERE agent_id = a.agent_id) AS total_certifications_count,
                    (SELECT COUNT(*) FROM agent_experience WHERE agent_id = a.agent_id) AS total_experiences_count,
                    (
                        SELECT COUNT(DISTINCT atr.topic_id)
                        FROM agent_topic_results atr
                        JOIN assessment_topics top ON atr.topic_id = top.topic_id
                        WHERE atr.agent_id = a.agent_id AND atr.passed = 1 AND top.status = 'ACTIVE'
                    ) AS passed_topics_count,
                    (
                        SELECT COUNT(DISTINCT atr.topic_id)
                        FROM agent_topic_results atr
                        JOIN assessment_topics top ON atr.topic_id = top.topic_id
                        WHERE atr.agent_id = a.agent_id AND top.status = 'ACTIVE'
                    ) AS attempted_topics_count
                FROM agents a
                JOIN users u ON a.user_id = u.user_id
                LEFT JOIN (
                    SELECT mp1.agent_id, mp1.predicted_competency, mp1.confidence, mp1.predicted_at, mp1.exam_result_id
                    FROM ml_predictions mp1
                    JOIN (
                        SELECT agent_id, MAX(prediction_id) AS max_pid
                        FROM ml_predictions
                        GROUP BY agent_id
                    ) sub ON mp1.prediction_id = sub.max_pid
                ) latest_p ON a.agent_id = latest_p.agent_id
                LEFT JOIN exam_results latest_er ON latest_p.exam_result_id = latest_er.exam_result_id
                ORDER BY a.agent_id ASC
            """)
            rows = cursor.fetchall()
            past_summary_map = _get_agents_past_tasks_summary(
                cursor, [r["agent_id"] for r in rows]
            )
            agents = []
            for r in rows:
                row = serialize_sql_row(r)
                if row.get("confidence") is not None:
                    c = float(row["confidence"])
                    row["confidence_percent"] = round(c * 100.0 if c <= 1.0 else c, 1)
                else:
                    row["confidence_percent"] = None
                hist = past_summary_map.get(row["agent_id"], {})
                row["past_tasks_count"] = hist.get("past_tasks_count", 0)
                row["rated_tasks_count"] = hist.get("rated_tasks_count", 0)
                row["average_rating"] = hist.get("average_rating")
                row["active_assignments_count"] = hist.get("active_assignments_count", 0)
                agents.append(row)
            return agents
    except Exception as e:
        logger.error(f"Error fetching admin agents directory: {e}")
        return []
    finally:
        conn.close()


def get_admin_tasks():
    """Retrieve list of tasks with category, configured requirements, compensation, and application count."""
    conn = get_mysql_connection()
    if not conn:
        return []

    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                SELECT 
                    t.task_id,
                    t.category_id,
                    c.category_name,
                    t.task_name,
                    t.employer_name,
                    t.description,
                    t.role_purpose,
                    t.intended_outcome,
                    t.target_stakeholders,
                    t.responsibilities_json,
                    t.status,
                    t.work_arrangement,
                    t.location,
                    t.working_hours,
                    t.deliverables,
                    t.deliverables_json,
                    t.required_skills,
                    t.skills_specification_json,
                    t.tools_resources_json,
                    t.payment_type,
                    t.currency,
                    t.hourly_rate_min,
                    t.hourly_rate_max,
                    t.fixed_budget,
                    t.compensation_amount,
                    t.payment_terms,
                    t.payment_frequency,
                    t.positions_count,
                    t.application_deadline,
                    t.expected_duration,
                    t.start_date,
                    t.work_conditions,
                    t.exam_id,
                    e.exam_name,
                    e.passing_score,
                    t.created_at,
                    t.updated_at,
                    tr.requirement_id,
                    tr.minimum_competency,
                    tr.required_certification_id,
                    cert.certification_name,
                    tr.minimum_experience_months,
                    tr.required_skill_id,
                    sk.skill_name,
                    tr.minimum_skill_score,
                    tr.exam_required,
                    (SELECT COUNT(*) FROM eligibility_evaluations ee WHERE ee.task_id = t.task_id) AS evaluation_count,
                    (SELECT COUNT(*) FROM task_applications ta WHERE ta.task_id = t.task_id) AS application_count,
                    (SELECT COUNT(*) FROM task_applications ta WHERE ta.task_id = t.task_id AND ta.status NOT IN ('Withdrawn', 'Rejected')) AS active_application_count,
                    (SELECT COUNT(*) FROM task_applications ta WHERE ta.task_id = t.task_id AND ta.status = 'Assigned') AS assigned_count
                FROM tasks t
                JOIN categories c ON t.category_id = c.category_id
                LEFT JOIN task_requirements tr ON t.task_id = tr.task_id
                LEFT JOIN certifications cert ON tr.required_certification_id = cert.certification_id
                LEFT JOIN skills sk ON tr.required_skill_id = sk.skill_id
                LEFT JOIN exams e ON t.exam_id = e.exam_id
                ORDER BY t.task_id DESC
            """)
            raw_tasks = cursor.fetchall()

            # Bulk load task_certifications and task_assessment_topics to avoid N+1 queries
            certs_by_task = {}
            topics_by_task = {}
            if raw_tasks:
                cursor.execute("""
                    SELECT tc.task_id, c.certification_id, c.certification_name
                    FROM task_certifications tc
                    JOIN certifications c ON tc.certification_id = c.certification_id
                    ORDER BY c.certification_name ASC
                """)
                for cr in cursor.fetchall():
                    certs_by_task.setdefault(cr["task_id"], []).append(serialize_sql_row(cr))

                cursor.execute("""
                    SELECT tat.task_id, tat.topic_id, tat.is_mandatory,
                           COALESCE(tat.passing_score, top.passing_score) AS passing_score,
                           tat.passing_score AS custom_passing_score,
                           top.passing_score AS default_passing_score,
                           top.topic_name
                    FROM task_assessment_topics tat
                    JOIN assessment_topics top ON tat.topic_id = top.topic_id
                    WHERE top.status = 'ACTIVE'
                    ORDER BY tat.topic_id ASC
                """)
                for tr_row in cursor.fetchall():
                    topics_by_task.setdefault(tr_row["task_id"], []).append(serialize_sql_row(tr_row))

            tasks = []
            for r in raw_tasks:
                item = serialize_sql_row(r)
                _hydrate_task_specification(item)
                item["payout"] = _format_task_payout(
                    item.get("payment_type"),
                    item.get("currency"),
                    item.get("hourly_rate_min"),
                    item.get("hourly_rate_max"),
                    item.get("fixed_budget"),
                    item.get("compensation_amount"),
                )
                tid = item["task_id"]
                pos = int(item.get("positions_count") or 1)
                assigned = int(item.get("assigned_count") or 0)
                item["positions_count"] = pos
                item["assigned_count"] = assigned
                item["remaining_positions"] = max(0, pos - assigned)
                item["staffing_status"] = f"{assigned}/{pos} Assigned"
                item["active_application_count"] = int(item.get("active_application_count") or 0)
                item["required_certifications"] = certs_by_task.get(tid, [])
                if not item["required_certifications"] and item.get("certification_name"):
                    item["required_certifications"] = [{
                        "certification_id": item.get("required_certification_id"),
                        "certification_name": item.get("certification_name"),
                    }]
                item["required_topics"] = topics_by_task.get(tid, [])
                tasks.append(item)

            if tasks:
                from backend.skills_and_docs import get_task_skills_map
                skills_map = get_task_skills_map(cursor, [t["task_id"] for t in tasks])
                for t in tasks:
                    t["task_skills"] = skills_map.get(t["task_id"], [])
            return tasks
    except Exception as e:
        logger.error(f"Error fetching admin tasks: {e}")
        return []
    finally:
        conn.close()


def get_task_metadata():
    """Retrieve category, certification, skill, and exam template lookup lists for task creation/editing."""
    conn = get_mysql_connection()
    if not conn:
        return {"categories": [], "certifications": [], "skills": [], "exams": []}

    try:
        with conn.cursor() as cursor:
            cursor.execute("SELECT category_id, category_name, description FROM categories ORDER BY category_name ASC")
            categories = [serialize_sql_row(r) for r in cursor.fetchall()]

            cursor.execute("SELECT certification_id, category_id, certification_name, description, validity_period_months FROM certifications ORDER BY certification_name ASC")
            certifications = [serialize_sql_row(r) for r in cursor.fetchall()]

            cursor.execute("""
                SELECT s.skill_id, s.category_id, c.category_name, s.skill_name, s.description
                FROM skills s
                JOIN categories c ON s.category_id = c.category_id
                WHERE s.is_active = 1
                ORDER BY c.category_name ASC, s.skill_name ASC
            """)
            skills = [serialize_sql_row(r) for r in cursor.fetchall()]

            cursor.execute("""
                SELECT 
                    e.exam_id, 
                    e.category_id, 
                    c.category_name, 
                    e.exam_name, 
                    e.description, 
                    e.passing_score, 
                    e.status,
                    (SELECT COUNT(*) FROM exam_questions eq WHERE eq.exam_id = e.exam_id) AS question_count
                FROM exams e
                JOIN categories c ON e.category_id = c.category_id
                WHERE e.status = 'ACTIVE'
                ORDER BY e.exam_name ASC
            """)
            exams = [serialize_sql_row(r) for r in cursor.fetchall()]

            cursor.execute("""
                SELECT 
                    top.topic_id, 
                    top.topic_name, 
                    top.category_id, 
                    c.category_name,
                    top.description, 
                    top.passing_score, 
                    top.estimated_minutes,
                    top.status
                FROM assessment_topics top
                LEFT JOIN categories c ON top.category_id = c.category_id
                WHERE top.status = 'ACTIVE'
                ORDER BY top.topic_name ASC
            """)
            topics = [serialize_sql_row(r) for r in cursor.fetchall()]

            return {
                "categories": categories,
                "certifications": certifications,
                "skills": skills,
                "exams": exams,
                "topics": topics
            }
    except Exception as e:
        logger.error(f"Error fetching task metadata: {e}")
        return {"categories": [], "certifications": [], "skills": [], "exams": [], "topics": []}
    finally:
        conn.close()


def get_admin_task_detail(task_id):
    """Retrieve complete task details, requirements, and metadata for a single task."""
    conn = get_mysql_connection()
    if not conn:
        return None

    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                SELECT 
                    t.task_id,
                    t.category_id,
                    c.category_name,
                    t.task_name,
                    t.employer_name,
                    t.description,
                    t.role_purpose,
                    t.intended_outcome,
                    t.target_stakeholders,
                    t.responsibilities_json,
                    t.status,
                    t.work_arrangement,
                    t.location,
                    t.working_hours,
                    t.deliverables,
                    t.deliverables_json,
                    t.required_skills,
                    t.skills_specification_json,
                    t.tools_resources_json,
                    t.payment_type,
                    t.currency,
                    t.hourly_rate_min,
                    t.hourly_rate_max,
                    t.fixed_budget,
                    t.compensation_amount,
                    t.payment_terms,
                    t.payment_frequency,
                    t.positions_count,
                    t.application_deadline,
                    t.expected_duration,
                    t.start_date,
                    t.work_conditions,
                    t.exam_id,
                    e.exam_name,
                    e.passing_score,
                    t.created_at,
                    t.updated_at,
                    tr.requirement_id,
                    tr.minimum_competency,
                    tr.required_certification_id,
                    cert.certification_name,
                    tr.minimum_experience_months,
                    tr.required_skill_id,
                    sk.skill_name,
                    tr.minimum_skill_score,
                    tr.exam_required,
                    (SELECT COUNT(*) FROM task_applications ta WHERE ta.task_id = t.task_id) AS application_count,
                    (SELECT COUNT(*) FROM task_applications ta WHERE ta.task_id = t.task_id AND ta.status = 'Assigned') AS assigned_count
                FROM tasks t
                JOIN categories c ON t.category_id = c.category_id
                LEFT JOIN task_requirements tr ON t.task_id = tr.task_id
                LEFT JOIN certifications cert ON tr.required_certification_id = cert.certification_id
                LEFT JOIN skills sk ON tr.required_skill_id = sk.skill_id
                LEFT JOIN exams e ON t.exam_id = e.exam_id
                WHERE t.task_id = %s
                LIMIT 1
            """, (task_id,))
            row = cursor.fetchone()
            if not row:
                return None

            task_data = serialize_sql_row(row)
            _hydrate_task_specification(task_data)
            pos_cnt = int(task_data.get("positions_count") or 1)
            asg_cnt = int(task_data.get("assigned_count") or 0)
            task_data["positions_count"] = pos_cnt
            task_data["assigned_count"] = asg_cnt
            task_data["remaining_positions"] = max(0, pos_cnt - asg_cnt)
            task_data["payout"] = _format_task_payout(
                task_data.get("payment_type"),
                task_data.get("currency"),
                task_data.get("hourly_rate_min"),
                task_data.get("hourly_rate_max"),
                task_data.get("fixed_budget"),
                task_data.get("compensation_amount"),
            )

            # Query multi-selected certifications
            try:
                cursor.execute("""
                    SELECT tc.certification_id, c.certification_name, c.description, c.validity_period_months
                    FROM task_certifications tc
                    JOIN certifications c ON tc.certification_id = c.certification_id
                    WHERE tc.task_id = %s
                """, (task_id,))
                cert_rows = cursor.fetchall()
                if cert_rows:
                    task_data["required_certification_ids"] = [r["certification_id"] for r in cert_rows]
                    task_data["certifications"] = [serialize_sql_row(r) for r in cert_rows]
                elif task_data.get("required_certification_id"):
                    task_data["required_certification_ids"] = [task_data["required_certification_id"]]
                    task_data["certifications"] = [{
                        "certification_id": task_data["required_certification_id"],
                        "certification_name": task_data.get("certification_name")
                    }]
                else:
                    task_data["required_certification_ids"] = []
                    task_data["certifications"] = []
            except Exception as e:
                logger.warning(f"Could not load task_certifications for detail: {e}")
                if task_data.get("required_certification_id"):
                    task_data["required_certification_ids"] = [task_data["required_certification_id"]]
                else:
                    task_data["required_certification_ids"] = []
                task_data["certifications"] = []

            # Query multi-selected assessment topics
            try:
                cursor.execute("""
                    SELECT tat.topic_id, tat.is_mandatory,
                           COALESCE(tat.passing_score, top.passing_score) AS passing_score,
                           tat.passing_score AS custom_passing_score,
                           top.passing_score AS default_passing_score,
                           top.topic_name, top.description, top.estimated_minutes
                    FROM task_assessment_topics tat
                    JOIN assessment_topics top ON tat.topic_id = top.topic_id
                    WHERE tat.task_id = %s
                    ORDER BY tat.topic_id ASC
                """, (task_id,))
                topic_rows = cursor.fetchall()
                task_data["required_topic_ids"] = [r["topic_id"] for r in topic_rows]
                task_data["topics"] = [serialize_sql_row(r) for r in topic_rows]
                task_data["required_topics_config"] = [
                    {
                        "topic_id": r["topic_id"],
                        "topic_name": r["topic_name"],
                        "is_mandatory": bool(r["is_mandatory"]),
                        "passing_score": float(r["passing_score"]) if r.get("passing_score") is not None else 70.0,
                        "custom_passing_score": float(r["custom_passing_score"]) if r.get("custom_passing_score") is not None else None,
                        "default_passing_score": float(r["default_passing_score"]) if r.get("default_passing_score") is not None else 70.0,
                    }
                    for r in topic_rows
                ]
            except Exception as e:
                logger.warning(f"Could not load task_assessment_topics for detail: {e}")
                task_data["required_topic_ids"] = []
                task_data["topics"] = []
                task_data["required_topics_config"] = []

            try:
                from backend.skills_and_docs import get_task_skills_map
                skills_map = get_task_skills_map(cursor, [task_id])
                t_skills = skills_map.get(task_id, [])
                task_data["task_skills"] = t_skills
                task_data["required_skill_ids"] = [s["skill_id"] for s in t_skills]
                task_data["mandatory_skill_ids"] = [s["skill_id"] for s in t_skills if s.get("is_mandatory")]
            except Exception as e:
                logger.warning(f"Could not load task_skills for detail: {e}")
                task_data["task_skills"] = []
                task_data["required_skill_ids"] = []
                task_data["mandatory_skill_ids"] = []

            return task_data
    except Exception as e:
        logger.error(f"Error fetching task {task_id} detail: {e}")
        return None
    finally:
        conn.close()


def _parse_json_field(raw_val, default):
    """Safely decode a MySQL JSON column value or JSON string."""
    if raw_val is None:
        return default
    if isinstance(raw_val, (list, dict)):
        return raw_val
    if isinstance(raw_val, str):
        s = raw_val.strip()
        if not s:
            return default
        try:
            parsed = json.loads(s)
            if isinstance(parsed, type(default)):
                return parsed
        except Exception:
            pass
    return default


def _normalize_string_list(raw_items, max_len=300):
    """Normalize a list (or newline-separated string) of items, deduplicating cleanly."""
    if raw_items is None:
        return []
    if isinstance(raw_items, str):
        items = [line.lstrip("-•* ").strip() for line in raw_items.splitlines()]
    elif isinstance(raw_items, list):
        items = [str(item).strip() for item in raw_items]
    else:
        return []

    seen = set()
    cleaned = []
    for text in items:
        if not text:
            continue
        clipped = text[:max_len]
        key = clipped.lower()
        if key not in seen:
            seen.add(key)
            cleaned.append(clipped)
    return cleaned


def _normalize_deliverables_list(raw_items):
    """Normalize structured task deliverables without forcing numeric targets on every entry."""
    if raw_items is None:
        return []
    if isinstance(raw_items, str):
        s = raw_items.strip()
        if not s:
            return []
        try:
            parsed = json.loads(s)
            raw_items = parsed if isinstance(parsed, list) else s.splitlines()
        except Exception:
            raw_items = s.splitlines()
    if not isinstance(raw_items, list):
        return []

    normalized = []
    for item in raw_items:
        if isinstance(item, str):
            desc = item.lstrip("-•* ").strip()[:400]
            if desc:
                normalized.append({
                    "description": desc,
                    "target_quantity": None,
                    "measurement_unit": None,
                    "reporting_period": None,
                    "notes": None,
                })
            continue
        if not isinstance(item, dict):
            continue
        desc = str(item.get("description") or "").strip()[:400]
        if not desc:
            continue
        raw_qty = item.get("target_quantity")
        qty = None
        if raw_qty not in (None, ""):
            try:
                num = float(raw_qty)
                if num < 0:
                    raise ValueError("Deliverable target quantity cannot be negative.")
                qty = int(num) if num.is_integer() else round(num, 2)
            except ValueError as ve:
                if "negative" in str(ve):
                    raise
                raise ValueError(f"Deliverable '{desc}' has an invalid target quantity.")
        unit = str(item.get("measurement_unit") or "").strip()[:80] or None
        period = str(item.get("reporting_period") or "").strip()[:80] or None
        notes = str(item.get("notes") or "").strip()[:400] or None
        normalized.append({
            "description": desc,
            "target_quantity": qty,
            "measurement_unit": unit,
            "reporting_period": period,
            "notes": notes,
        })
    return normalized


def _normalize_skills_specification(raw_spec):
    """Normalize task skills into {mandatory: [...], preferred: [...]} without duplicates."""
    if raw_spec is None:
        return {"mandatory": [], "preferred": []}
    if isinstance(raw_spec, str):
        raw_spec = _parse_json_field(raw_spec, {})

    mandatory_raw = []
    preferred_raw = []
    if isinstance(raw_spec, dict):
        mandatory_raw = raw_spec.get("mandatory") or []
        preferred_raw = raw_spec.get("preferred") or []
    elif isinstance(raw_spec, list):
        for entry in raw_spec:
            if isinstance(entry, dict):
                name = str(entry.get("name") or entry.get("skill_name") or "").strip()
                if name:
                    if entry.get("is_mandatory", True):
                        mandatory_raw.append(name)
                    else:
                        preferred_raw.append(name)
            elif isinstance(entry, str) and entry.strip():
                mandatory_raw.append(entry.strip())

    mandatory = _normalize_string_list(mandatory_raw, max_len=120)
    mandatory_keys = {m.lower() for m in mandatory}
    preferred = [
        p for p in _normalize_string_list(preferred_raw, max_len=120)
        if p.lower() not in mandatory_keys
    ]
    return {"mandatory": mandatory, "preferred": preferred}


def _format_deliverables_text(deliverables_list):
    """Build readable bullet text from structured deliverables to keep legacy field aligned."""
    lines = []
    for d in deliverables_list or []:
        desc = d.get("description")
        if not desc:
            continue
        target_bits = []
        if d.get("target_quantity") is not None:
            target_bits.append(str(d["target_quantity"]))
        if d.get("measurement_unit"):
            target_bits.append(d["measurement_unit"])
        if d.get("reporting_period"):
            target_bits.append(d["reporting_period"])
        suffix = f" ({' '.join(target_bits)})" if target_bits else ""
        lines.append(f"- {desc}{suffix}")
    return "\n".join(lines) or None


def _format_task_payout(payment_type, currency, hourly_rate_min, hourly_rate_max, fixed_budget, compensation_amount=None):
    """Format compensation transparently without inventing fallback amounts."""
    curr = (currency or "KES").strip().upper()[:10]
    p_type = (payment_type or "Fixed Budget").strip()

    if p_type == "Hourly" and hourly_rate_min is not None:
        h_min = float(hourly_rate_min)
        h_max = float(hourly_rate_max) if hourly_rate_max is not None else None
        if h_max and h_max > h_min:
            return f"{curr} {h_min:,.0f} - {h_max:,.0f} / hr"
        return f"{curr} {h_min:,.0f} / hr"

    if p_type == "Daily":
        amt = compensation_amount if compensation_amount is not None else fixed_budget
        if amt is not None:
            return f"{curr} {float(amt):,.0f} / day"
        return None

    if p_type == "Task-Based":
        amt = compensation_amount if compensation_amount is not None else fixed_budget
        if amt is not None:
            return f"{curr} {float(amt):,.0f} / task"
        return None

    amt = fixed_budget if fixed_budget is not None else compensation_amount
    if amt is not None:
        return f"{curr} {float(amt):,.0f} (Fixed Budget)"
    return None


def _hydrate_task_specification(row_dict):
    """Hydrate structured JSON columns onto a serialized task dictionary cleanly."""
    if not isinstance(row_dict, dict):
        return row_dict

    raw_resp = row_dict.pop("responsibilities_json", None)
    raw_deliv = row_dict.pop("deliverables_json", None)
    raw_skills = row_dict.pop("skills_specification_json", None)
    raw_tools = row_dict.pop("tools_resources_json", None)

    row_dict["responsibilities"] = _normalize_string_list(_parse_json_field(raw_resp, []))
    row_dict["deliverables_structured"] = _normalize_deliverables_list(_parse_json_field(raw_deliv, []))

    parsed_skills = _normalize_skills_specification(_parse_json_field(raw_skills, {"mandatory": [], "preferred": []}))
    row_dict["skills_specification"] = parsed_skills
    row_dict["tools_and_resources"] = _normalize_string_list(_parse_json_field(raw_tools, []), max_len=150)

    if row_dict.get("compensation_amount") is not None:
        try:
            row_dict["compensation_amount"] = float(row_dict["compensation_amount"])
        except Exception:
            pass
    if row_dict.get("start_date") is not None:
        sd = row_dict["start_date"]
        row_dict["start_date"] = sd.isoformat()[:10] if hasattr(sd, "isoformat") else str(sd).split("T")[0]
    return row_dict


class EligibilityViolationError(ValueError):
    """Raised when deterministic Stage 1 eligibility checks block an operation."""

    def __init__(self, message, unmet_requirements=None, eligibility=None):
        super().__init__(message)
        self.unmet_requirements = unmet_requirements or []
        self.eligibility = eligibility or {}


def _compute_verified_experience_months(cursor, agent_id, cached_experience_months=0):
    """
    Compute verified work-experience months from VERIFIED `agent_experience` rows
    using interval merging to prevent double-counting overlapping tenures.
    Falls back to cached `agents.experience_months` only when the agent has no
    `agent_experience` records at all (legacy seeded test fixtures).
    """
    cursor.execute("SELECT COUNT(*) AS cnt FROM agent_experience WHERE agent_id = %s", (agent_id,))
    total_rows = int((cursor.fetchone() or {}).get("cnt") or 0)
    if total_rows == 0:
        return int(cached_experience_months or 0)

    cursor.execute(
        """
        SELECT start_date, end_date, is_current
        FROM agent_experience
        WHERE agent_id = %s AND verification_status = 'VERIFIED'
        ORDER BY start_date ASC
        """,
        (agent_id,),
    )
    rows = cursor.fetchall()
    today = datetime.now().date()
    intervals = []
    for r in rows:
        start = r["start_date"]
        if isinstance(start, str):
            start = datetime.strptime(start, "%Y-%m-%d").date()
        end = r["end_date"]
        if r["is_current"] or not end:
            end = today
        elif isinstance(end, str):
            end = datetime.strptime(end, "%Y-%m-%d").date()
        if start and end and start <= end:
            intervals.append((start, end))

    if not intervals:
        return 0

    intervals.sort(key=lambda x: (x[0], x[1]))
    merged = []
    for start, end in intervals:
        if not merged or start > merged[-1][1]:
            merged.append([start, end])
        else:
            merged[-1][1] = max(merged[-1][1], end)

    total = 0
    for start, end in merged:
        months = (end.year - start.year) * 12 + (end.month - start.month)
        total += max(1, months)
    return total


def _build_task_spec_snapshot(cursor, task_id):
    """Capture an immutable JSON-safe snapshot of a task's original specification."""
    cursor.execute(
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
            t.start_date, t.work_conditions, t.exam_id,
            tr.minimum_competency, tr.minimum_experience_months,
            tr.required_certification_id, tr.exam_required,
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
    row = cursor.fetchone()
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

    cursor.execute(
        """
        SELECT tc.certification_id, c.certification_name
        FROM task_certifications tc
        JOIN certifications c ON tc.certification_id = c.certification_id
        WHERE tc.task_id = %s AND tc.is_mandatory = 1
        ORDER BY tc.certification_id
        """,
        (task_id,),
    )
    req_certs = [serialize_sql_row(r) for r in cursor.fetchall()]
    if not req_certs and row_ser.get("required_certification_id"):
        req_certs = [{
            "certification_id": row_ser["required_certification_id"],
            "certification_name": row_ser.get("required_certification_name"),
        }]

    cursor.execute(
        """
        SELECT tat.topic_id, tat.is_mandatory, top.topic_name,
               COALESCE(tat.passing_score, top.passing_score) AS passing_score,
               top.estimated_minutes
        FROM task_assessment_topics tat
        JOIN assessment_topics top ON tat.topic_id = top.topic_id
        WHERE tat.task_id = %s AND top.status = 'ACTIVE'
        ORDER BY tat.topic_id
        """,
        (task_id,),
    )
    req_topics = [serialize_sql_row(r) for r in cursor.fetchall()]

    from backend.skills_and_docs import get_task_skills_map
    task_skills = get_task_skills_map(cursor, [task_id]).get(task_id, [])

    return {
        "task_id": row_ser["task_id"],
        "category_id": row_ser.get("category_id"),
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


def evaluate_agent_task_eligibility(cursor, agent_id, user_id, task_id):
    """
    Single authoritative Stage 1 deterministic eligibility evaluator used before
    formal assignment (and shared with applicant evaluation).
    Evaluates:
      1. Active agent account status
      2. Verified work-experience tenure >= task minimum_experience_months
      3. All mandatory certifications verified and unexpired (both task_certifications & legacy required_certification_id)
      4. All mandatory task assessment topics passed at or above per-task passing_score
         (or exam_results fallback when no topics configured), respecting assessment resets
         and excluding unsubmitted/draft/invalidated attempts.
    """
    cursor.execute(
        "SELECT agent_id, experience_months, status FROM agents WHERE agent_id = %s LIMIT 1",
        (agent_id,),
    )
    agent = cursor.fetchone()
    if not agent:
        raise ValueError(f"Agent {agent_id} not found.")

    cursor.execute(
        """
        SELECT t.task_id, t.task_name, t.status, t.exam_id,
               e.passing_score AS exam_passing_score,
               tr.minimum_experience_months, tr.required_certification_id, tr.exam_required,
               c.certification_name AS legacy_cert_name
        FROM tasks t
        LEFT JOIN task_requirements tr ON t.task_id = tr.task_id
        LEFT JOIN exams e ON t.exam_id = e.exam_id
        LEFT JOIN certifications c ON tr.required_certification_id = c.certification_id
        WHERE t.task_id = %s
        LIMIT 1
        """,
        (task_id,),
    )
    task = cursor.fetchone()
    if not task:
        raise ValueError(f"Task {task_id} not found.")

    unmet_requirements = []

    # 1. Active account status
    agent_status = agent.get("status") or "ACTIVE"
    account_active = agent_status == "ACTIVE"
    if not account_active:
        unmet_requirements.append(f"Agent account is '{agent_status}' (must be ACTIVE).")

    # 2. Verified Experience
    min_exp = int(task.get("minimum_experience_months") or 0)
    agent_exp = _compute_verified_experience_months(cursor, agent_id, agent.get("experience_months") or 0)
    experience_met = agent_exp >= min_exp
    if not experience_met:
        unmet_requirements.append(
            f"Verified work experience is {agent_exp} month(s); task requires at least {min_exp} month(s)."
        )

    # 3. Mandatory Certifications (task_certifications + legacy task_requirements.required_certification_id)
    cursor.execute(
        """
        SELECT tc.certification_id, c.certification_name
        FROM task_certifications tc
        JOIN certifications c ON tc.certification_id = c.certification_id
        WHERE tc.task_id = %s AND tc.is_mandatory = 1
        ORDER BY tc.certification_id
        """,
        (task_id,),
    )
    req_certs = list(cursor.fetchall())
    req_cert_ids = {r["certification_id"] for r in req_certs}
    if task.get("required_certification_id") and task["required_certification_id"] not in req_cert_ids:
        req_certs.append({
            "certification_id": task["required_certification_id"],
            "certification_name": task.get("legacy_cert_name") or f"Certification #{task['required_certification_id']}",
        })
        req_cert_ids.add(task["required_certification_id"])

    cursor.execute(
        """
        SELECT ac.certification_id, c.certification_name, ac.status, ac.expiry_date
        FROM agent_certifications ac
        JOIN certifications c ON ac.certification_id = c.certification_id
        WHERE ac.agent_id = %s AND ac.status IN ('ACTIVE', 'VERIFIED')
          AND (ac.expiry_date IS NULL OR ac.expiry_date >= CURDATE())
        """,
        (agent_id,),
    )
    active_cert_rows = cursor.fetchall()
    active_cert_ids = {r["certification_id"] for r in active_cert_rows}

    cursor.execute(
        "SELECT certification_id, status FROM agent_certifications WHERE agent_id = %s",
        (agent_id,),
    )
    all_agent_cert_statuses = {}
    for cr in cursor.fetchall():
        all_agent_cert_statuses.setdefault(cr["certification_id"], []).append(cr["status"])

    certification_checks = []
    missing_certifications = []
    certification_met = True
    for rc in req_certs:
        cid = rc["certification_id"]
        cname = rc["certification_name"]
        if cid in active_cert_ids:
            certification_checks.append({
                "certification_id": cid,
                "certification_name": cname,
                "status": "Verified",
            })
        else:
            certification_met = False
            missing_certifications.append(cname)
            statuses_for_cert = all_agent_cert_statuses.get(cid, [])
            if "PENDING" in statuses_for_cert:
                c_stat = "Pending Verification"
                unmet_requirements.append(f"Required certification '{cname}' is pending verification.")
            elif "REJECTED" in statuses_for_cert:
                c_stat = "Rejected"
                unmet_requirements.append(f"Required certification '{cname}' was rejected and is not verified.")
            elif any(s in ("ACTIVE", "VERIFIED") for s in statuses_for_cert):
                c_stat = "Expired"
                unmet_requirements.append(f"Required certification '{cname}' has expired.")
            else:
                c_stat = "Missing"
                unmet_requirements.append(f"Missing verified mandatory certification: '{cname}'.")
            certification_checks.append({
                "certification_id": cid,
                "certification_name": cname,
                "status": c_stat,
            })

    # 4. Mandatory Assessments
    cursor.execute(
        """
        SELECT log_id, created_at FROM audit_logs
        WHERE user_id = %s AND action = 'ASSESSMENT_RESET_REQUESTED'
        ORDER BY log_id DESC LIMIT 1
        """,
        (user_id,),
    )
    reset_row = cursor.fetchone()
    reset_log_id = reset_row["log_id"] if reset_row else None
    reset_time = reset_row["created_at"] if reset_row else None

    cursor.execute(
        """
        SELECT log_id FROM audit_logs
        WHERE user_id = %s AND action = 'ASSESSMENT_COMPLETED'
        ORDER BY log_id DESC LIMIT 1
        """,
        (user_id,),
    )
    completed_row = cursor.fetchone()
    completed_log_id = completed_row["log_id"] if completed_row else None
    is_reset = bool(reset_log_id and (not completed_log_id or reset_log_id > completed_log_id))

    exam_req = bool(task.get("exam_required"))
    required_topics_summary = []
    assessment_met = True

    if exam_req:
        cursor.execute(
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
        configured_topics = cursor.fetchall()
        if not configured_topics and task.get("exam_id"):
            cursor.execute(
                """
                SELECT DISTINCT eq.topic_id, 1 AS is_mandatory, top.topic_name, top.passing_score
                FROM exam_questions eq
                JOIN assessment_topics top ON eq.topic_id = top.topic_id
                WHERE eq.exam_id = %s AND top.status = 'ACTIVE'
                ORDER BY eq.topic_id
                """,
                (task["exam_id"],),
            )
            configured_topics = cursor.fetchall()

        if configured_topics:
            topic_ids = [r["topic_id"] for r in configured_topics]
            placeholders = ",".join(["%s"] * len(topic_ids))
            valid_topic_results = {}
            if not is_reset:
                cursor.execute(
                    f"""
                    SELECT atr.topic_id, atr.score, atr.passed, atr.completed_at, atr.attempt_id
                    FROM agent_topic_results atr
                    LEFT JOIN assessment_attempts att ON atr.attempt_id = att.attempt_id
                    WHERE atr.agent_id = %s
                      AND atr.topic_id IN ({placeholders})
                      AND (att.status IS NULL OR att.status = 'SUBMITTED')
                      AND (%s IS NULL OR atr.completed_at >= %s)
                    ORDER BY atr.completed_at DESC, atr.result_id DESC
                    """,
                    [agent_id] + topic_ids + [reset_time, reset_time],
                )
                for tr in cursor.fetchall():
                    if tr["topic_id"] not in valid_topic_results:
                        valid_topic_results[tr["topic_id"]] = tr

            any_mandatory = False
            for ct in configured_topics:
                tid = ct["topic_id"]
                tname = ct["topic_name"]
                is_mand = bool(ct.get("is_mandatory", True))
                if is_mand:
                    any_mandatory = True
                threshold = float(ct["passing_score"])
                tr = valid_topic_results.get(tid) if not is_reset else None
                score = float(tr["score"]) if tr and tr.get("score") is not None else None
                passed = bool(tr and not is_reset and score is not None and score >= threshold)
                required_topics_summary.append({
                    "topic_id": tid,
                    "topic_name": tname,
                    "is_mandatory": is_mand,
                    "passing_score": threshold,
                    "score": score,
                    "passed": passed,
                    "completed_at": (
                        tr["completed_at"].isoformat()
                        if tr and hasattr(tr.get("completed_at"), "isoformat")
                        else (str(tr.get("completed_at")) if tr and tr.get("completed_at") else None)
                    ),
                })
                if is_mand and not passed:
                    assessment_met = False
                    if score is None:
                        unmet_requirements.append(
                            f"Mandatory assessment '{tname}' has not been completed (requires {threshold:.0f}%)."
                        )
                    else:
                        unmet_requirements.append(
                            f"Mandatory assessment '{tname}' failed ({score:.0f}% achieved; {threshold:.0f}% required)."
                        )
            if not any_mandatory:
                assessment_met = False
                unmet_requirements.append("Task requires assessment verification, but no mandatory topics passed.")
        elif task.get("exam_id"):
            req_exam_threshold = float(task.get("exam_passing_score") or 70.0)
            if is_reset:
                assessment_met = False
                unmet_requirements.append(
                    f"Required assessment was reset and must be passed (>= {req_exam_threshold:.0f}%)."
                )
            else:
                cursor.execute(
                    """
                    SELECT er.assessment_score, er.passed
                    FROM exam_results er
                    LEFT JOIN assessment_attempts att ON er.attempt_id = att.attempt_id
                    WHERE er.agent_id = %s AND er.exam_id = %s
                      AND (att.status IS NULL OR att.status = 'SUBMITTED')
                      AND (%s IS NULL OR er.completed_at >= %s)
                    ORDER BY er.completed_at DESC, er.exam_result_id DESC
                    LIMIT 1
                    """,
                    (agent_id, task["exam_id"], reset_time, reset_time),
                )
                er = cursor.fetchone()
                er_score = float(er["assessment_score"]) if er and er.get("assessment_score") is not None else None
                if not (er and er.get("passed") and er_score is not None and er_score >= req_exam_threshold):
                    assessment_met = False
                    if er_score is None:
                        unmet_requirements.append(
                            f"Mandatory exam has not been completed (requires {req_exam_threshold:.0f}%)."
                        )
                    else:
                        unmet_requirements.append(
                            f"Mandatory exam failed ({er_score:.0f}% achieved; {req_exam_threshold:.0f}% required)."
                        )
        else:
            assessment_met = False
            unmet_requirements.append("Task requires a competency assessment, but no assessment topics are configured.")

    is_eligible = bool(account_active and experience_met and certification_met and assessment_met)
    return {
        "is_eligible": is_eligible,
        "account_active": account_active,
        "experience_met": experience_met,
        "certification_met": certification_met,
        "assessment_met": assessment_met,
        "agent_experience_months": agent_exp,
        "minimum_experience_months": min_exp,
        "missing_certifications": missing_certifications,
        "certification_checks": certification_checks,
        "required_topics": required_topics_summary,
        "verified_certifications": [serialize_sql_row(r) for r in active_cert_rows],
        "is_reset": is_reset,
        "unmet_requirements": unmet_requirements,
    }


def _validate_task_payload(task_data, cursor=None, existing_row=None):
    """
    Independently validate and normalize task creation/update payload.
    Enforces business rules for title, category, description, structured specification,
    compensation, work arrangement, eligibility requirements, and assessment configuration.
    When `existing_row` is provided, omitted optional specification keys preserve existing DB values.
    """
    existing = existing_row or {}

    def _opt_str(key, max_len=None):
        if existing_row is not None and key not in task_data:
            val = existing.get(key)
        else:
            val = task_data.get(key)
        if val is None:
            return None
        s = str(val).strip()
        if not s:
            return None
        return s[:max_len] if max_len else s

    task_name = (task_data.get("task_name") or "").strip()
    if not task_name:
        raise ValueError("Task title is required.")
    if len(task_name) < 5:
        raise ValueError("Task title must be at least 5 characters long.")
    if len(task_name) > 150:
        raise ValueError("Task title cannot exceed 150 characters.")

    # Generic title rejection
    generic_names = {"task 1", "task 2", "task", "test", "test task", "new task", "sample task", "untitled"}
    if task_name.lower() in generic_names:
        raise ValueError(f"Task title '{task_name}' is too generic. Please provide a descriptive title (e.g. 'Customer Support Specialist').")

    # Category validation
    raw_cat = task_data.get("category_id")
    if not raw_cat:
        raise ValueError("Task category is required.")
    try:
        category_id = int(raw_cat)
    except (ValueError, TypeError):
        raise ValueError("Invalid category ID format.")

    if cursor:
        cursor.execute("SELECT category_id FROM categories WHERE category_id = %s", (category_id,))
        if not cursor.fetchone():
            raise ValueError(f"Category ID {category_id} does not exist.")

    # Status
    status = (task_data.get("status") or "DRAFT").upper().strip()
    if status not in ("DRAFT", "ACTIVE", "IN_PROGRESS", "CANCELLED"):
        raise ValueError("Invalid task status. Must be DRAFT, ACTIVE, IN_PROGRESS, or CANCELLED.")

    is_publish = (status == "ACTIVE")

    # Overview & Description fields
    employer_name = _opt_str("employer_name", 150)
    description = (task_data.get("description") or "").strip()
    if is_publish and len(description) < 20:
        raise ValueError("Detailed task description is required when publishing (minimum 20 characters).")
    role_purpose = _opt_str("role_purpose")
    intended_outcome = _opt_str("intended_outcome")
    target_stakeholders = _opt_str("target_stakeholders", 255)

    # Key Responsibilities
    if existing_row is not None and "responsibilities" not in task_data and "responsibilities_json" not in task_data:
        responsibilities = _normalize_string_list(_parse_json_field(existing.get("responsibilities_json"), []))
    else:
        raw_resp = task_data.get("responsibilities") if "responsibilities" in task_data else task_data.get("responsibilities_json")
        responsibilities = _normalize_string_list(raw_resp)

    # Expected Deliverables (structured + legacy string sync)
    if existing_row is not None and "deliverables_structured" not in task_data and "deliverables_json" not in task_data and "deliverables" not in task_data:
        deliverables_structured = _normalize_deliverables_list(_parse_json_field(existing.get("deliverables_json"), []))
        deliverables = existing.get("deliverables")
    else:
        raw_deliv_struct = (
            task_data.get("deliverables_structured")
            if "deliverables_structured" in task_data
            else task_data.get("deliverables_json")
        )
        deliverables = _opt_str("deliverables")
        if raw_deliv_struct is not None:
            deliverables_structured = _normalize_deliverables_list(raw_deliv_struct)
            if not deliverables and deliverables_structured:
                deliverables = _format_deliverables_text(deliverables_structured)
        elif existing_row is not None and existing.get("deliverables_json") is not None and "deliverables" in task_data and not task_data.get("deliverables"):
            deliverables_structured = []
        elif existing_row is not None and existing.get("deliverables_json") is not None and "deliverables" not in task_data:
            deliverables_structured = _normalize_deliverables_list(_parse_json_field(existing.get("deliverables_json"), []))
        else:
            deliverables_structured = []

    # Required & Preferred Skills (task-level structured specification + legacy string sync)
    if existing_row is not None and "skills_specification" not in task_data and "skills_specification_json" not in task_data and "required_skills" not in task_data:
        skills_specification = _normalize_skills_specification(_parse_json_field(existing.get("skills_specification_json"), {"mandatory": [], "preferred": []}))
        required_skills = existing.get("required_skills")
    else:
        raw_skills_spec = (
            task_data.get("skills_specification")
            if "skills_specification" in task_data
            else task_data.get("skills_specification_json")
        )
        raw_skills = task_data.get("required_skills")
        if isinstance(raw_skills, list):
            required_skills = ", ".join([str(s).strip() for s in raw_skills if str(s).strip()]) or None
        elif isinstance(raw_skills, str):
            required_skills = raw_skills.strip() or None
        else:
            required_skills = existing.get("required_skills") if (existing_row is not None and "required_skills" not in task_data) else None

        if raw_skills_spec is not None:
            skills_specification = _normalize_skills_specification(raw_skills_spec)
            if not required_skills:
                combined_skills = skills_specification["mandatory"] + skills_specification["preferred"]
                required_skills = ", ".join(combined_skills) or None
        elif existing_row is not None and "required_skills" not in task_data:
            skills_specification = _normalize_skills_specification(_parse_json_field(existing.get("skills_specification_json"), {"mandatory": [], "preferred": []}))
        else:
            skills_specification = {"mandatory": [], "preferred": []}

    # Tools & Resources
    if existing_row is not None and "tools_and_resources" not in task_data and "tools_resources_json" not in task_data:
        tools_and_resources = _normalize_string_list(_parse_json_field(existing.get("tools_resources_json"), []), max_len=150)
    else:
        raw_tools = (
            task_data.get("tools_and_resources")
            if "tools_and_resources" in task_data
            else task_data.get("tools_resources_json")
        )
        tools_and_resources = _normalize_string_list(raw_tools, max_len=150)

    # Work Arrangement
    work_arrangement = (task_data.get("work_arrangement") or "Remote").strip()
    if work_arrangement not in ("Remote", "Hybrid", "On-site"):
        work_arrangement = "Remote"

    location = (task_data.get("location") or "").strip() or None
    if is_publish and work_arrangement in ("Hybrid", "On-site") and not location:
        raise ValueError(f"Location or eligible region is required for {work_arrangement} work arrangement.")

    working_hours = _opt_str("working_hours", 150)
    work_conditions = _opt_str("work_conditions")

    raw_start_date = existing.get("start_date") if (existing_row is not None and "start_date" not in task_data) else task_data.get("start_date")
    start_date = None
    if raw_start_date not in (None, ""):
        try:
            if isinstance(raw_start_date, str):
                sd_parsed = datetime.strptime(raw_start_date.split("T")[0], "%Y-%m-%d").date()
            else:
                sd_parsed = raw_start_date
            start_date = sd_parsed.strftime("%Y-%m-%d")
        except Exception:
            raise ValueError("Start date must be a valid date in YYYY-MM-DD format.")

    # Compensation
    payment_type = (task_data.get("payment_type") or "Fixed Budget").strip()
    if payment_type not in ("Hourly", "Fixed Budget", "Daily", "Task-Based"):
        payment_type = "Fixed Budget"

    currency = (task_data.get("currency") or "KES").strip().upper()[:10]

    hourly_rate_min = None
    hourly_rate_max = None
    fixed_budget = None
    compensation_amount = None
    payment_terms = _opt_str("payment_terms", 255)
    payment_frequency = _opt_str("payment_frequency", 100)

    if payment_type == "Hourly":
        raw_h_min = task_data.get("hourly_rate_min") if task_data.get("hourly_rate_min") is not None else task_data.get("hourly_rate")
        raw_h_max = task_data.get("hourly_rate_max") if task_data.get("hourly_rate_max") is not None else task_data.get("max_hourly_rate")

        if is_publish:
            if raw_h_min in (None, ""):
                raise ValueError("Minimum hourly rate is required for hourly compensation.")
            try:
                hourly_rate_min = float(raw_h_min)
                if hourly_rate_min <= 0:
                    raise ValueError("Minimum hourly rate must be greater than zero.")
            except (ValueError, TypeError):
                raise ValueError("Minimum hourly rate must be a valid positive number.")

            if raw_h_max not in (None, ""):
                try:
                    hourly_rate_max = float(raw_h_max)
                    if hourly_rate_max < hourly_rate_min:
                        raise ValueError("Maximum hourly rate cannot be less than minimum hourly rate.")
                except (ValueError, TypeError):
                    raise ValueError("Maximum hourly rate must be a valid number.")
        else:
            if raw_h_min not in (None, ""):
                try:
                    hourly_rate_min = float(raw_h_min)
                except Exception:
                    pass
            if raw_h_max not in (None, ""):
                try:
                    hourly_rate_max = float(raw_h_max)
                except Exception:
                    pass
        compensation_amount = hourly_rate_min

    elif payment_type == "Fixed Budget":
        raw_budget = (
            task_data.get("fixed_budget")
            if task_data.get("fixed_budget") not in (None, "")
            else (
                task_data.get("total_budget")
                if task_data.get("total_budget") not in (None, "")
                else task_data.get("compensation_amount")
            )
        )
        if is_publish:
            if raw_budget in (None, ""):
                raise ValueError("Total fixed budget is required for fixed-price work.")
            try:
                fixed_budget = float(raw_budget)
                if fixed_budget <= 0:
                    raise ValueError("Total fixed budget must be greater than zero.")
            except (ValueError, TypeError):
                raise ValueError("Total fixed budget must be a valid positive number.")
        else:
            if raw_budget not in (None, ""):
                try:
                    fixed_budget = float(raw_budget)
                except Exception:
                    pass
        compensation_amount = fixed_budget

    elif payment_type in ("Daily", "Task-Based"):
        raw_amt = (
            task_data.get("compensation_amount")
            if task_data.get("compensation_amount") not in (None, "")
            else task_data.get("fixed_budget")
        )
        label = "Daily rate" if payment_type == "Daily" else "Per-task compensation amount"
        if is_publish:
            if raw_amt in (None, ""):
                raise ValueError(f"{label} is required for {payment_type} compensation.")
            try:
                compensation_amount = float(raw_amt)
                if compensation_amount <= 0:
                    raise ValueError(f"{label} must be greater than zero.")
            except (ValueError, TypeError):
                raise ValueError(f"{label} must be a valid positive number.")
        else:
            if raw_amt not in (None, ""):
                try:
                    compensation_amount = float(raw_amt)
                except Exception:
                    pass

    # Positions count: strictly positive whole number
    raw_positions = task_data.get("positions_count") if task_data.get("positions_count") is not None else task_data.get("positions_available", 1)
    if isinstance(raw_positions, bool):
        raise ValueError("Available positions must be a positive whole number.")
    try:
        pos_float = float(raw_positions)
        if not pos_float.is_integer() or int(pos_float) < 1:
            raise ValueError("Available positions must be a positive whole number (at least 1).")
        positions_count = int(pos_float)
    except (ValueError, TypeError):
        raise ValueError("Available positions must be a positive whole number (at least 1).")

    # Application deadline
    raw_deadline = task_data.get("application_deadline")
    application_deadline = None
    if raw_deadline:
        try:
            if isinstance(raw_deadline, str):
                deadline_date = datetime.strptime(raw_deadline.split("T")[0], "%Y-%m-%d").date()
            else:
                deadline_date = raw_deadline

            if is_publish and deadline_date < datetime.now().date():
                raise ValueError("Application deadline must be a future date.")
            application_deadline = deadline_date.strftime("%Y-%m-%d")
        except ValueError as ve:
            if "future date" in str(ve):
                raise ve
            raise ValueError("Application deadline must be a valid date in YYYY-MM-DD format.")
    elif is_publish:
        raise ValueError("Application deadline is required when publishing a task.")

    expected_duration = (task_data.get("expected_duration") or "").strip() or None

    # Section C: Eligibility requirements
    min_comp = (task_data.get("minimum_competency") or "ELIGIBLE").upper().strip()
    if min_comp not in ("ELIGIBLE", "NOT_ELIGIBLE", "NEEDS_IMPROVEMENT", "BASIC", "COMPETENT", "ADVANCED"):
        min_comp = "ELIGIBLE"

    raw_min_exp = task_data.get("minimum_experience_months") if task_data.get("minimum_experience_months") is not None else task_data.get("min_experience_months", 0)
    try:
        min_exp = max(0, int(raw_min_exp or 0))
    except (ValueError, TypeError):
        min_exp = 0

    # Certifications: accept required_certification_ids (list) or legacy required_certification_id (int)
    raw_cert_ids = task_data.get("required_certification_ids")
    cert_ids = []
    if isinstance(raw_cert_ids, list):
        for cid in raw_cert_ids:
            try:
                if cid not in (None, "", 0, "0"):
                    cert_ids.append(int(cid))
            except (ValueError, TypeError):
                pass
    elif task_data.get("required_certification_id") not in (None, "", "NONE", 0, "0"):
        try:
            cert_ids.append(int(task_data["required_certification_id"]))
        except (ValueError, TypeError):
            pass

    if cursor and cert_ids:
        format_strings = ','.join(['%s'] * len(cert_ids))
        cursor.execute(f"SELECT certification_id FROM certifications WHERE certification_id IN ({format_strings})", tuple(cert_ids))
        existing_cids = {r["certification_id"] for r in cursor.fetchall()}
        invalid_cids = [cid for cid in cert_ids if cid not in existing_cids]
        if invalid_cids:
            raise ValueError(f"Certification ID(s) {invalid_cids} do not exist.")

    primary_cert_id = cert_ids[0] if cert_ids else None

    raw_skill_id = task_data.get("required_skill_id")
    skill_id = None
    if raw_skill_id not in (None, "", "NONE", 0, "0"):
        try:
            skill_id = int(raw_skill_id)
        except (ValueError, TypeError):
            skill_id = None

    raw_skill_score = task_data.get("minimum_skill_score")
    min_skill_score = None
    if raw_skill_score not in (None, ""):
        try:
            min_skill_score = max(0.0, min(100.0, float(raw_skill_score)))
        except (ValueError, TypeError):
            min_skill_score = None

    # Section D: Assessment configuration (supports per-topic passing_score & is_mandatory)
    exam_req = 1 if bool(task_data.get("exam_required") or task_data.get("assessment_required")) else 0
    raw_exam_id = task_data.get("exam_id")
    raw_topic_configs = task_data.get("required_topics_config")
    raw_topic_ids = task_data.get("required_topic_ids")

    topic_configs = []
    seen_tids = set()

    if isinstance(raw_topic_configs, list) and len(raw_topic_configs) > 0:
        for cfg in raw_topic_configs:
            if not isinstance(cfg, dict):
                continue
            raw_tid = cfg.get("topic_id")
            if raw_tid in (None, "", 0, "0"):
                continue
            try:
                tid = int(raw_tid)
            except (ValueError, TypeError):
                raise ValueError("Invalid assessment topic ID in topic configuration.")
            if tid in seen_tids:
                continue
            seen_tids.add(tid)

            raw_pass = cfg.get("passing_score")
            custom_pass = None
            if raw_pass not in (None, ""):
                try:
                    custom_pass = round(float(raw_pass), 2)
                except (ValueError, TypeError):
                    raise ValueError(f"Passing threshold for topic {tid} must be numeric.")
                if custom_pass < 1.0 or custom_pass > 100.0:
                    raise ValueError("Topic passing threshold must be between 1% and 100%.")

            is_mand = True if cfg.get("is_mandatory") is None else bool(cfg.get("is_mandatory"))
            topic_configs.append({
                "topic_id": tid,
                "is_mandatory": is_mand,
                "passing_score": custom_pass,
            })
    elif isinstance(raw_topic_ids, list):
        for tid in raw_topic_ids:
            try:
                if tid not in (None, "", 0, "0"):
                    int_tid = int(tid)
                    if int_tid not in seen_tids:
                        seen_tids.add(int_tid)
                        topic_configs.append({
                            "topic_id": int_tid,
                            "is_mandatory": True,
                            "passing_score": None,
                        })
            except (ValueError, TypeError):
                pass

    topic_ids = [c["topic_id"] for c in topic_configs]
    exam_id = None

    if exam_req:
        if raw_exam_id not in (None, "", 0, "0"):
            try:
                exam_id = int(raw_exam_id)
            except (ValueError, TypeError):
                raise ValueError("Invalid exam template ID.")

        if cursor:
            if topic_ids:
                format_strings = ','.join(['%s'] * len(topic_ids))
                cursor.execute(f"SELECT topic_id FROM assessment_topics WHERE topic_id IN ({format_strings}) AND status = 'ACTIVE'", tuple(topic_ids))
                existing_tids = {r["topic_id"] for r in cursor.fetchall()}
                invalid_tids = [tid for tid in topic_ids if tid not in existing_tids]
                if invalid_tids:
                    raise ValueError(f"Assessment topic ID(s) {invalid_tids} are not active or do not exist.")

                if not exam_id:
                    cursor.execute(f"SELECT DISTINCT exam_id FROM exam_questions WHERE topic_id IN ({format_strings}) AND exam_id IS NOT NULL LIMIT 1", tuple(topic_ids))
                    mapped_row = cursor.fetchone()
                    if mapped_row and mapped_row.get("exam_id"):
                        exam_id = mapped_row["exam_id"]

            elif is_publish and not exam_id:
                raise ValueError("At least one assessment topic must be selected when task assessment is enabled.")

            if exam_id:
                cursor.execute("SELECT exam_id, category_id, status FROM exams WHERE exam_id = %s", (exam_id,))
                exam_row = cursor.fetchone()
                if not exam_row:
                    raise ValueError(f"Assessment template ID {exam_id} does not exist.")
                if exam_row["status"] != "ACTIVE":
                    raise ValueError("Selected assessment template is not ACTIVE.")
            else:
                cursor.execute("SELECT exam_id FROM exams WHERE category_id = %s AND status = 'ACTIVE' LIMIT 1", (category_id,))
                matching_exam = cursor.fetchone()
                if matching_exam:
                    exam_id = matching_exam["exam_id"]

    return {
        "task_name": task_name,
        "employer_name": employer_name,
        "category_id": category_id,
        "description": description,
        "role_purpose": role_purpose,
        "intended_outcome": intended_outcome,
        "target_stakeholders": target_stakeholders,
        "responsibilities": responsibilities,
        "responsibilities_json": json.dumps(responsibilities) if responsibilities else None,
        "status": status,
        "work_arrangement": work_arrangement,
        "location": location,
        "working_hours": working_hours,
        "deliverables": deliverables,
        "deliverables_structured": deliverables_structured,
        "deliverables_json": json.dumps(deliverables_structured) if deliverables_structured else None,
        "required_skills": required_skills,
        "skills_specification": skills_specification,
        "skills_specification_json": (
            json.dumps(skills_specification)
            if (skills_specification.get("mandatory") or skills_specification.get("preferred"))
            else None
        ),
        "tools_and_resources": tools_and_resources,
        "tools_resources_json": json.dumps(tools_and_resources) if tools_and_resources else None,
        "payment_type": payment_type,
        "currency": currency,
        "hourly_rate_min": hourly_rate_min,
        "hourly_rate_max": hourly_rate_max,
        "fixed_budget": fixed_budget,
        "compensation_amount": compensation_amount,
        "payment_terms": payment_terms,
        "payment_frequency": payment_frequency,
        "positions_count": positions_count,
        "application_deadline": application_deadline,
        "expected_duration": expected_duration,
        "start_date": start_date,
        "work_conditions": work_conditions,
        "minimum_competency": min_comp,
        "required_certification_id": primary_cert_id,
        "required_certification_ids": cert_ids,
        "minimum_experience_months": min_exp,
        "required_skill_id": skill_id,
        "minimum_skill_score": min_skill_score,
        "exam_required": exam_req,
        "exam_id": exam_id,
        "required_topic_ids": topic_ids,
        "required_topics_config": topic_configs,
    }


def _sync_task_certifications(cursor, task_id, cert_ids):
    """Synchronize task_certifications table with selected certification IDs."""
    try:
        cursor.execute("DELETE FROM task_certifications WHERE task_id = %s", (task_id,))
        for cid in cert_ids:
            cursor.execute("""
                INSERT IGNORE INTO task_certifications (task_id, certification_id, is_mandatory)
                VALUES (%s, %s, 1)
            """, (task_id, cid))
    except Exception as e:
        logger.warning(f"Could not sync task_certifications: {e}")


def _sync_task_assessment_topics(cursor, task_id, exam_id, exam_required, category_id=None, topic_ids=None, topic_configs=None):
    """
    Synchronize task_assessment_topics with explicit topic configs (supporting per-task passing_score
    and is_mandatory) or fallback topic_ids / exam / category resolution.
    """
    cursor.execute("DELETE FROM task_assessment_topics WHERE task_id = %s", (task_id,))
    if not exam_required:
        return

    final_configs = list(topic_configs) if topic_configs else []
    if not final_configs and topic_ids:
        final_configs = [{"topic_id": tid, "is_mandatory": True, "passing_score": None} for tid in topic_ids]

    if not final_configs and exam_id:
        cursor.execute("SELECT DISTINCT topic_id FROM exam_questions WHERE exam_id = %s AND topic_id IS NOT NULL", (exam_id,))
        final_configs = [{"topic_id": r["topic_id"], "is_mandatory": True, "passing_score": None} for r in cursor.fetchall()]

    if not final_configs and category_id:
        cursor.execute("SELECT topic_id FROM assessment_topics WHERE category_id = %s AND status = 'ACTIVE'", (category_id,))
        final_configs = [{"topic_id": r["topic_id"], "is_mandatory": True, "passing_score": None} for r in cursor.fetchall()]

    for cfg in final_configs:
        cursor.execute("""
            INSERT IGNORE INTO task_assessment_topics (task_id, topic_id, is_mandatory, passing_score)
            VALUES (%s, %s, %s, %s)
        """, (
            task_id,
            cfg["topic_id"],
            1 if cfg.get("is_mandatory", True) else 0,
            cfg.get("passing_score"),
        ))


def create_task_with_requirements(task_data, admin_user_id=None):
    """
    Create a new task and its requirements transactionally.
    Logs an audit event for tracking.
    """
    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database connection unavailable.")

    try:
        with conn.cursor() as cursor:
            validated = _validate_task_payload(task_data, cursor=cursor)

            cursor.execute("""
                INSERT INTO tasks (
                    category_id, task_name, employer_name, description, role_purpose, intended_outcome,
                    target_stakeholders, responsibilities_json, status,
                    work_arrangement, location, working_hours, deliverables, deliverables_json,
                    required_skills, skills_specification_json, tools_resources_json,
                    payment_type, currency, hourly_rate_min, hourly_rate_max, fixed_budget,
                    compensation_amount, payment_terms, payment_frequency,
                    positions_count, application_deadline, expected_duration, start_date, work_conditions, exam_id
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """, (
                validated["category_id"], validated["task_name"], validated["employer_name"],
                validated["description"], validated["role_purpose"], validated["intended_outcome"],
                validated["target_stakeholders"], validated["responsibilities_json"], validated["status"],
                validated["work_arrangement"], validated["location"], validated["working_hours"],
                validated["deliverables"], validated["deliverables_json"],
                validated["required_skills"], validated["skills_specification_json"], validated["tools_resources_json"],
                validated["payment_type"], validated["currency"], validated["hourly_rate_min"],
                validated["hourly_rate_max"], validated["fixed_budget"], validated["compensation_amount"],
                validated["payment_terms"], validated["payment_frequency"],
                validated["positions_count"], validated["application_deadline"], validated["expected_duration"],
                validated["start_date"], validated["work_conditions"], validated["exam_id"]
            ))
            task_id = cursor.lastrowid

            cursor.execute("""
                INSERT INTO task_requirements (
                    task_id, minimum_competency, required_certification_id,
                    minimum_experience_months, required_skill_id,
                    minimum_skill_score, exam_required
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s)
            """, (
                task_id, validated["minimum_competency"], validated["required_certification_id"],
                validated["minimum_experience_months"], validated["required_skill_id"],
                validated["minimum_skill_score"], validated["exam_required"]
            ))
            requirement_id = cursor.lastrowid

            # Synchronize task certifications
            _sync_task_certifications(cursor, task_id, validated["required_certification_ids"])

            # Synchronize task assessment topics (with optional per-task thresholds)
            _sync_task_assessment_topics(
                cursor,
                task_id,
                validated["exam_id"],
                validated["exam_required"],
                validated["category_id"],
                validated["required_topic_ids"],
                topic_configs=validated["required_topics_config"],
            )

            # Synchronize task skills catalogue tags
            from backend.skills_and_docs import sync_task_skills
            sync_task_skills(
                cursor,
                task_id,
                skill_ids=task_data.get("required_skill_ids"),
                mandatory_skill_ids=task_data.get("mandatory_skill_ids"),
                required_skills_text=validated["required_skills"],
                actor_user_id=admin_user_id,
            )

            # Audit log
            cursor.execute("""
                INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                VALUES (%s, 'TASK_CREATED', 'tasks', %s, %s, NOW())
            """, (admin_user_id, task_id, json.dumps({
                "task_name": validated["task_name"],
                "category_id": validated["category_id"],
                "status": validated["status"],
                "minimum_competency": validated["minimum_competency"],
                "payment_type": validated["payment_type"]
            })))

        conn.commit()
        return {
            "task_id": task_id,
            "requirement_id": requirement_id,
            "task_name": validated["task_name"],
            "status": validated["status"]
        }
    except Exception as e:
        conn.rollback()
        logger.error(f"Error creating task: {e}")
        if isinstance(e, ValueError):
            raise e
        raise RuntimeError(f"Failed to create task: {str(e)}")
    finally:
        conn.close()


def update_task_with_requirements(task_id, task_data, admin_user_id=None):
    """Update an existing task and its requirements transactionally while preserving omitted fields."""
    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database connection unavailable.")

    try:
        with conn.cursor() as cursor:
            cursor.execute("SELECT * FROM tasks WHERE task_id = %s", (task_id,))
            existing = cursor.fetchone()
            if not existing:
                raise ValueError(f"Task with ID {task_id} not found.")

            validated = _validate_task_payload(task_data, cursor=cursor, existing_row=existing)

            if existing["status"] == "IN_PROGRESS":
                cursor.execute(
                    "SELECT COUNT(*) AS cnt FROM task_applications WHERE task_id = %s AND status = 'Assigned'",
                    (task_id,),
                )
                assigned_cnt = int((cursor.fetchone() or {}).get("cnt") or 0)
                if validated["positions_count"] < assigned_cnt:
                    raise ValueError(
                        f"Cannot reduce positions_count below currently assigned agents ({assigned_cnt})."
                    )
                if validated["status"] in ("ACTIVE", "IN_PROGRESS"):
                    validated["status"] = "ACTIVE" if validated["positions_count"] > assigned_cnt else "IN_PROGRESS"

            # Preserve existing exam_id if assessment config was omitted on a partial update
            exam_id_to_save = validated["exam_id"]
            has_topic_payload = any(
                k in task_data
                for k in ("required_topics_config", "required_topic_ids", "exam_required", "assessment_required", "exam_id")
            )
            if not has_topic_payload:
                exam_id_to_save = existing.get("exam_id")

            cursor.execute("""
                UPDATE tasks
                SET 
                    category_id = %s, task_name = %s, employer_name = %s, description = %s,
                    role_purpose = %s, intended_outcome = %s, target_stakeholders = %s,
                    responsibilities_json = %s, status = %s,
                    work_arrangement = %s, location = %s, working_hours = %s,
                    deliverables = %s, deliverables_json = %s,
                    required_skills = %s, skills_specification_json = %s, tools_resources_json = %s,
                    payment_type = %s, currency = %s, hourly_rate_min = %s, hourly_rate_max = %s,
                    fixed_budget = %s, compensation_amount = %s, payment_terms = %s, payment_frequency = %s,
                    positions_count = %s, application_deadline = %s, expected_duration = %s,
                    start_date = %s, work_conditions = %s, exam_id = %s,
                    updated_at = NOW()
                WHERE task_id = %s
            """, (
                validated["category_id"], validated["task_name"], validated["employer_name"],
                validated["description"], validated["role_purpose"], validated["intended_outcome"],
                validated["target_stakeholders"], validated["responsibilities_json"], validated["status"],
                validated["work_arrangement"], validated["location"], validated["working_hours"],
                validated["deliverables"], validated["deliverables_json"],
                validated["required_skills"], validated["skills_specification_json"], validated["tools_resources_json"],
                validated["payment_type"], validated["currency"], validated["hourly_rate_min"],
                validated["hourly_rate_max"], validated["fixed_budget"], validated["compensation_amount"],
                validated["payment_terms"], validated["payment_frequency"],
                validated["positions_count"], validated["application_deadline"], validated["expected_duration"],
                validated["start_date"], validated["work_conditions"], exam_id_to_save,
                task_id
            ))

            cursor.execute("SELECT * FROM task_requirements WHERE task_id = %s LIMIT 1", (task_id,))
            req_row = cursor.fetchone()
            has_cert_payload = ("required_certification_ids" in task_data or "required_certification_id" in task_data)
            has_exp_payload = ("minimum_experience_months" in task_data or "min_experience_months" in task_data)
            has_exam_flag_payload = ("exam_required" in task_data or "assessment_required" in task_data)

            if req_row:
                next_cert_id = validated["required_certification_id"] if has_cert_payload else req_row["required_certification_id"]
                next_min_exp = validated["minimum_experience_months"] if has_exp_payload else req_row["minimum_experience_months"]
                next_exam_req = validated["exam_required"] if has_exam_flag_payload else req_row["exam_required"]
                next_min_comp = validated["minimum_competency"] if "minimum_competency" in task_data else req_row["minimum_competency"]
                next_skill_id = validated["required_skill_id"] if "required_skill_id" in task_data else req_row["required_skill_id"]
                next_skill_score = validated["minimum_skill_score"] if "minimum_skill_score" in task_data else req_row["minimum_skill_score"]

                cursor.execute("""
                    UPDATE task_requirements
                    SET minimum_competency = %s, required_certification_id = %s,
                        minimum_experience_months = %s, required_skill_id = %s,
                        minimum_skill_score = %s, exam_required = %s
                    WHERE task_id = %s
                """, (
                    next_min_comp, next_cert_id, next_min_exp,
                    next_skill_id, next_skill_score, next_exam_req, task_id
                ))
            else:
                cursor.execute("""
                    INSERT INTO task_requirements (
                        task_id, minimum_competency, required_certification_id,
                        minimum_experience_months, required_skill_id,
                        minimum_skill_score, exam_required
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s)
                """, (
                    task_id, validated["minimum_competency"], validated["required_certification_id"],
                    validated["minimum_experience_months"], validated["required_skill_id"],
                    validated["minimum_skill_score"], validated["exam_required"]
                ))

            # Synchronize task certifications only if certification fields were sent
            if has_cert_payload:
                _sync_task_certifications(cursor, task_id, validated["required_certification_ids"])

            # Synchronize task assessment topics only if topic/exam config fields were sent
            if has_topic_payload:
                _sync_task_assessment_topics(
                    cursor,
                    task_id,
                    exam_id_to_save,
                    validated["exam_required"],
                    validated["category_id"],
                    validated["required_topic_ids"],
                    topic_configs=validated["required_topics_config"],
                )

            # Synchronize task skills catalogue tags only if skill fields were sent
            if any(k in task_data for k in ("required_skill_ids", "mandatory_skill_ids", "required_skills", "skills_specification", "skills_specification_json")):
                from backend.skills_and_docs import sync_task_skills
                sync_task_skills(
                    cursor,
                    task_id,
                    skill_ids=task_data.get("required_skill_ids"),
                    mandatory_skill_ids=task_data.get("mandatory_skill_ids"),
                    required_skills_text=validated["required_skills"],
                    actor_user_id=admin_user_id,
                )

            cursor.execute("""
                INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                VALUES (%s, 'TASK_UPDATED', 'tasks', %s, %s, NOW())
            """, (admin_user_id, task_id, json.dumps({
                "task_name": validated["task_name"],
                "category_id": validated["category_id"],
                "status": validated["status"]
            })))

        conn.commit()
        return True
    except Exception as e:
        conn.rollback()
        logger.error(f"Error updating task {task_id}: {e}")
        if isinstance(e, ValueError):
            raise e
        raise RuntimeError(f"Failed to update task: {str(e)}")
    finally:
        conn.close()


def set_task_status(task_id, status, admin_user_id=None):
    """Toggle or update status of a task (DRAFT, ACTIVE, IN_PROGRESS, CANCELLED)."""
    if status not in ("DRAFT", "ACTIVE", "IN_PROGRESS", "CANCELLED"):
        raise ValueError(f"Invalid status: {status}. Allowed statuses: DRAFT, ACTIVE, IN_PROGRESS, CANCELLED.")

    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database connection unavailable.")

    try:
        with conn.cursor() as cursor:
            cursor.execute("SELECT task_id, task_name, status FROM tasks WHERE task_id = %s", (task_id,))
            task = cursor.fetchone()
            if not task:
                raise ValueError(f"Task {task_id} not found.")

            if task["status"] == "IN_PROGRESS":
                raise ValueError("Cannot permanently delete an IN_PROGRESS task with assigned agents. Cancel it instead to preserve history.")

            cursor.execute("SELECT COUNT(*) AS cnt FROM task_applications WHERE task_id = %s", (task_id,))
            if int((cursor.fetchone() or {}).get("cnt") or 0) > 0:
                raise ValueError("Cannot permanently delete a task with existing applications. Cancel the task instead to preserve history.")

            cursor.execute("SELECT COUNT(*) AS cnt FROM eligibility_evaluations WHERE task_id = %s", (task_id,))
            if int((cursor.fetchone() or {}).get("cnt") or 0) > 0:
                raise ValueError("Cannot permanently delete a task with eligibility evaluation history. Cancel the task instead to preserve records.")

            cursor.execute("UPDATE tasks SET status = %s, updated_at = NOW() WHERE task_id = %s", (status, task_id))

            cursor.execute("""
                INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                VALUES (%s, 'TASK_STATUS_CHANGED', 'tasks', %s, %s, NOW())
            """, (admin_user_id, task_id, json.dumps({
                "previous_status": task["status"],
                "new_status": status,
                "task_name": task["task_name"]
            })))

        conn.commit()
        return True
    except ValueError:
        conn.rollback()
        raise
    except Exception as e:
        conn.rollback()
        logger.error(f"Error changing status for task {task_id}: {e}")
        raise RuntimeError(f"Failed to set status: {str(e)}")
    finally:
        conn.close()


def delete_task(task_id, admin_user_id=None):
    """
    Permanently delete a task and its associated requirements, topic links, and evaluations.
    Safely nullifies task references in attempts and logs audit event.
    """
    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database connection unavailable.")

    try:
        with conn.cursor() as cursor:
            cursor.execute("SELECT task_id, task_name, status FROM tasks WHERE task_id = %s", (task_id,))
            task = cursor.fetchone()
            if not task:
                raise ValueError(f"Task {task_id} not found.")

            if task["status"] == "IN_PROGRESS":
                raise ValueError("Cannot permanently delete an IN_PROGRESS task with assigned agents. Cancel it instead to preserve history.")

            cursor.execute("SELECT COUNT(*) AS cnt FROM task_applications WHERE task_id = %s", (task_id,))
            if int((cursor.fetchone() or {}).get("cnt") or 0) > 0:
                raise ValueError("Cannot permanently delete a task with existing applications. Cancel the task instead to preserve history.")

            cursor.execute("SELECT COUNT(*) AS cnt FROM eligibility_evaluations WHERE task_id = %s", (task_id,))
            if int((cursor.fetchone() or {}).get("cnt") or 0) > 0:
                raise ValueError("Cannot permanently delete a task with eligibility evaluation history. Cancel the task instead to preserve records.")

            # 1. Nullify references in assessment_attempts
            cursor.execute("UPDATE assessment_attempts SET task_id = NULL WHERE task_id = %s", (task_id,))

            # 2. Delete recommendations linked to this task
            cursor.execute("DELETE FROM task_recommendations WHERE task_id = %s", (task_id,))

            # 3. Delete eligibility evaluations linked to this task
            cursor.execute("DELETE FROM eligibility_evaluations WHERE task_id = %s", (task_id,))

            # 4. Delete task applications linked to this task
            cursor.execute("DELETE FROM task_applications WHERE task_id = %s", (task_id,))

            # 5. Delete task topic associations
            cursor.execute("DELETE FROM task_assessment_topics WHERE task_id = %s", (task_id,))

            # 6. Delete task requirements
            cursor.execute("DELETE FROM task_requirements WHERE task_id = %s", (task_id,))

            # 7. Delete the task record itself
            cursor.execute("DELETE FROM tasks WHERE task_id = %s", (task_id,))

            # 8. Record audit log
            cursor.execute("""
                INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                VALUES (%s, 'TASK_DELETED', 'tasks', %s, %s, NOW())
            """, (admin_user_id, task_id, json.dumps({
                "deleted_task_id": task_id,
                "task_name": task["task_name"],
                "last_status": task["status"]
            })))

        conn.commit()
        return True
    except ValueError:
        conn.rollback()
        raise
    except Exception as e:
        conn.rollback()
        logger.error(f"Error deleting task {task_id}: {e}")
        raise RuntimeError(f"Failed to delete task: {str(e)}")
    finally:
        conn.close()


# Centralized competency and topic registry
COMPETENCY_TOPIC_REGISTRY = {
    1: {
        "topic_id": 1,
        "name": "Product Knowledge",
        "slug": "prod",
        "score_key": "applicant_prod_score",
        "gap_key": "product_knowledge_gap",
        "min_key": "task_min_prod",
        "default_min": 70.0,
    },
    2: {
        "topic_id": 2,
        "name": "Sales Techniques and Objection Handling",
        "slug": "sales",
        "score_key": "applicant_sales_score",
        "gap_key": "sales_skill_gap",
        "min_key": "task_min_sales",
        "default_min": 70.0,
    },
    3: {
        "topic_id": 3,
        "name": "Customer Communication",
        "slug": "comm",
        "score_key": "applicant_comm_score",
        "gap_key": "communication_gap",
        "min_key": "task_min_comm",
        "default_min": 75.0,
    },
    4: {
        "topic_id": 4,
        "name": "Customer Relationship Management",
        "slug": "cs",
        "score_key": "applicant_cs_score",
        "gap_key": "customer_service_gap",
        "min_key": "task_min_cs",
        "default_min": 75.0,
    },
}

# Explicit competency assessment states
COMPETENCY_STATE_ASSESSED_AND_PASSED = "ASSESSED_AND_PASSED"
COMPETENCY_STATE_ASSESSED_AND_FAILED = "ASSESSED_AND_FAILED"
COMPETENCY_STATE_NOT_ASSESSED = "NOT_ASSESSED"
COMPETENCY_STATE_NOT_REQUIRED = "NOT_REQUIRED"


def build_task_suitability_features(
    agent_data,
    task_data,
    certs=None,
    topic_scores=None,
    latest_score=None,
    strict=False,
    required_topic_ids=None,
):
    """
    Constructs the centralized Stage 2 feature dictionary containing the exact 5-feature
    Phase 3/4 schema (`STAGE2_V2_FEATURES`: weighted_skill_margin, min_skill_margin,
    weakest_link_deficit, exp_surplus_tanh, difficulty_tier) alongside the 28-feature
    legacy keys for backward compatibility.

    When `strict=True` (used in live Stage 2 inference), missing required assessment scores
    or experience values raise a ValueError rather than fabricating defaults.
    """
    from src.stage2_feature_engineering import build_complete_stage2_feature_dict

    if not isinstance(agent_data, dict) or not isinstance(task_data, dict):
        raise ValueError("agent_data and task_data must be dictionaries.")

    certs = certs or []
    topic_scores = topic_scores or {}

    if strict:
        if agent_data.get("experience_months") is None:
            raise ValueError("Missing applicant 'experience_months' for Stage 2 feature engineering.")
        if bool(task_data.get("exam_required")) and latest_score is None:
            raise ValueError("Missing required assessment score for Stage 2 feature engineering.")

    # Task minimums & difficulty
    task_min_exp = float(task_data.get("minimum_experience_months") or 0.0)
    task_min_assessment = float(task_data.get("exam_passing_score") or 70.0)
    task_category = task_data.get("category_name") or task_data.get("task_category")

    # Difficulty tier: 1 (Entry/Low), 2 (Intermediate/Medium), 3 (High/Advanced)
    if task_data.get("difficulty_tier") in (1, 2, 3, 1.0, 2.0, 3.0):
        diff_tier = int(task_data["difficulty_tier"])
    elif task_min_exp >= 24:
        diff_tier = 3
    elif task_min_exp >= 12:
        diff_tier = 2
    else:
        diff_tier = 1

    # Applicant attributes
    app_rel_exp = float(agent_data.get("experience_months") or 0.0)
    app_sales_exp = float(agent_data.get("sales_experience_months") or 0.0)
    app_cs_exp = float(agent_data.get("customer_service_experience_months") or 0.0)
    if app_sales_exp == 0.0 and app_rel_exp > 0.0:
        app_sales_exp = round(app_rel_exp * 0.4, 1)
    if app_cs_exp == 0.0 and app_rel_exp > 0.0:
        app_cs_exp = round(app_rel_exp * 0.4, 1)

    app_cert_count = float(len(certs))

    # Cert flags by category keyword
    has_sales_cert = 0.0
    has_cs_cert = 0.0
    has_tech_cert = 0.0
    for c in certs:
        c_name = (c.get("certification_name") or "").lower()
        if any(w in c_name for w in ("sale", "market", "negotiat", "retail", "business")):
            has_sales_cert = 1.0
        if any(w in c_name for w in ("customer", "support", "service", "client", "care")):
            has_cs_cert = 1.0
        if any(w in c_name for w in ("tech", "network", "develop", "it", "cloud", "secur", "data", "admin")):
            has_tech_cert = 1.0

    # Assessment & topic scores
    if latest_score is not None:
        app_assessment_score = float(latest_score)
    elif strict:
        if topic_scores:
            app_assessment_score = float(sum(float(v) for v in topic_scores.values()) / len(topic_scores))
        else:
            app_assessment_score = float(task_min_assessment)
    else:
        app_assessment_score = 75.0

    # Resolve required topic IDs from argument or task_data
    if required_topic_ids is None and "required_topic_ids" in task_data:
        required_topic_ids = set(task_data["required_topic_ids"])
    elif required_topic_ids is not None:
        required_topic_ids = set(required_topic_ids)

    # Sub-skill minimum thresholds
    task_min_comm = float(task_data.get("task_min_comm", 75.0 if task_category and "support" in str(task_category).lower() else 70.0))
    task_min_prod = float(task_data.get("task_min_prod", 70.0))
    task_min_sales = float(task_data.get("task_min_sales", 70.0))
    task_min_cs = float(task_data.get("task_min_cs", 75.0 if task_category and "support" in str(task_category).lower() else 70.0))

    # Dynamic topic score assignment with task-specific isolation:
    # If required_topic_ids is provided, non-required topics do NOT penalize the candidate.
    if required_topic_ids:
        # Topic 3: Customer Communication
        if 3 in required_topic_ids:
            app_comm_score = float(topic_scores.get(3, topic_scores.get("communication_score", app_assessment_score)))
        else:
            app_comm_score = max(task_min_comm, app_assessment_score)

        # Topic 1: Product Knowledge
        if 1 in required_topic_ids:
            app_prod_score = float(topic_scores.get(1, topic_scores.get("product_knowledge_score", app_assessment_score)))
        else:
            app_prod_score = max(task_min_prod, app_assessment_score)

        # Topic 2: Sales Techniques
        if 2 in required_topic_ids:
            app_sales_score = float(topic_scores.get(2, topic_scores.get("sales_skill_score", app_assessment_score)))
        else:
            app_sales_score = max(task_min_sales, app_assessment_score)

        # Topic 4: Customer Relationship Management
        if 4 in required_topic_ids:
            app_cs_score = float(topic_scores.get(4, topic_scores.get("customer_service_score", app_assessment_score)))
        else:
            app_cs_score = max(task_min_cs, app_assessment_score)

        # Active margins only consider the required topics
        active_margins = []
        if 3 in required_topic_ids:
            active_margins.append(app_comm_score - task_min_comm)
        if 1 in required_topic_ids:
            active_margins.append(app_prod_score - task_min_prod)
        if 2 in required_topic_ids:
            active_margins.append(app_sales_score - task_min_sales)
        if 4 in required_topic_ids:
            active_margins.append(app_cs_score - task_min_cs)

        if not active_margins:
            active_margins.append(app_assessment_score - task_min_assessment)

        isolated_min_margin = min(active_margins)
        isolated_weakest_deficit = min(0.0, isolated_min_margin)
    else:
        # Full backward compatibility mode (when required_topic_ids not specified)
        app_comm_score = float(topic_scores.get(3, topic_scores.get("communication_score", app_assessment_score)))
        app_prod_score = float(topic_scores.get(1, topic_scores.get("product_knowledge_score", app_assessment_score)))
        app_sales_score = float(topic_scores.get(2, topic_scores.get("sales_skill_score", app_assessment_score)))
        app_cs_score = float(topic_scores.get(4, topic_scores.get("customer_service_score", app_assessment_score)))
        isolated_min_margin = None
        isolated_weakest_deficit = None

    raw_context = {
        "task_category": task_category,
        "difficulty_tier": diff_tier,
        "task_min_exp": task_min_exp,
        "task_min_assessment": task_min_assessment,
        "task_min_comm": task_min_comm,
        "task_min_prod": task_min_prod,
        "task_min_sales": task_min_sales,
        "task_min_cs": task_min_cs,
        "applicant_relevant_exp": app_rel_exp,
        "applicant_sales_exp": app_sales_exp,
        "applicant_cs_exp": app_cs_exp,
        "applicant_cert_count": app_cert_count,
        "applicant_has_sales_cert": has_sales_cert,
        "applicant_has_cs_cert": has_cs_cert,
        "applicant_has_tech_cert": has_tech_cert,
        "applicant_assessment_score": app_assessment_score,
        "applicant_comm_score": app_comm_score,
        "applicant_prod_score": app_prod_score,
        "applicant_sales_score": app_sales_score,
        "applicant_cs_score": app_cs_score,
    }
    if required_topic_ids is not None:
        raw_context["required_topic_ids"] = list(required_topic_ids)
    if isolated_min_margin is not None:
        raw_context["min_skill_margin"] = isolated_min_margin
        raw_context["weakest_link_deficit"] = isolated_weakest_deficit

    return build_complete_stage2_feature_dict(raw_context)


def _record_stage2_inference_if_changed(
    cursor,
    application_id,
    task_id,
    agent_id,
    suitability_info,
    model_trace,
):
    """
    Persist a Stage 2 LR v3 advisory prediction into `stage2_inference_logs`
    when no identical prediction exists for (application_id, task_id, agent_id, model_version).
    Strictly non-fatal so telemetry logging never disrupts applicant retrieval or assignment.
    """
    try:
        raw_score = suitability_info.get("suitability_score")
        if raw_score is None:
            return False

        score = round(float(raw_score), 4)
        raw_pct = suitability_info.get("suitability_percent")
        pct = round(float(raw_pct if raw_pct is not None else score * 100.0), 2)
        predicted_class = int(suitability_info.get("predicted_class") or 0)
        advisory_tier = str(
            suitability_info.get("advisory_tier")
            or suitability_info.get("suitability_label")
            or "Needs Review"
        )[:64]
        advisory_tier_code = str(suitability_info.get("advisory_tier_code") or "caution")[:32]
        applied_threshold = round(
            float(suitability_info.get("applied_threshold") or (model_trace or {}).get("applied_threshold") or 0.60),
            2,
        )
        model_name = str((model_trace or {}).get("model_name") or "VerifyMesh_Stage2_Suitability_LR_v3")[:120]
        model_version = str((model_trace or {}).get("model_version") or "3.0.0")[:32]
        model_sha256 = (model_trace or {}).get("model_sha256")
        if model_sha256 is not None:
            model_sha256 = str(model_sha256)[:64]
        feature_snapshot_json = json.dumps(suitability_info.get("engineered_features") or {})

        if application_id is not None:
            cursor.execute(
                """
                SELECT suitability_score, advisory_tier_code
                FROM stage2_inference_logs
                WHERE application_id = %s AND task_id = %s AND agent_id = %s AND model_version = %s
                ORDER BY inference_id DESC
                LIMIT 1
                """,
                (application_id, task_id, agent_id, model_version),
            )
        else:
            cursor.execute(
                """
                SELECT suitability_score, advisory_tier_code
                FROM stage2_inference_logs
                WHERE application_id IS NULL AND task_id = %s AND agent_id = %s AND model_version = %s
                ORDER BY inference_id DESC
                LIMIT 1
                """,
                (task_id, agent_id, model_version),
            )

        prev = cursor.fetchone()
        if prev is not None:
            if (
                abs(float(prev["suitability_score"]) - score) < 0.0001
                and prev["advisory_tier_code"] == advisory_tier_code
            ):
                return False

        cursor.execute(
            """
            INSERT INTO stage2_inference_logs (
                application_id, task_id, agent_id, model_name, model_version, model_sha256,
                suitability_score, suitability_percent, predicted_class,
                advisory_tier, advisory_tier_code, applied_threshold, feature_snapshot_json
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                application_id,
                task_id,
                agent_id,
                model_name,
                model_version,
                model_sha256,
                score,
                pct,
                predicted_class,
                advisory_tier,
                advisory_tier_code,
                applied_threshold,
                feature_snapshot_json,
            ),
        )
        return True
    except Exception as ex:
        logger.warning(
            f"Non-fatal: could not persist Stage 2 inference log for app={application_id}, task={task_id}: {ex}"
        )
        return False


def _get_agents_past_tasks_summary(cursor, agent_ids):
    """
    Batch-load real completed task history, performance ratings, and current active
    assignment workload per agent for Workforce Officer decision support.
    """
    unique_ids = sorted({int(aid) for aid in (agent_ids or []) if aid is not None})
    summary = {
        aid: {
            "past_tasks_count": 0,
            "rated_tasks_count": 0,
            "average_rating": None,
            "active_assignments_count": 0,
            "past_tasks": [],
        }
        for aid in unique_ids
    }
    if not unique_ids:
        return summary

    placeholders = ", ".join(["%s"] * len(unique_ids))
    cursor.execute(
        f"""
        SELECT
            tas.assignment_id,
            tas.task_id,
            tas.agent_id,
            tas.assignment_status,
            tas.assigned_at,
            tas.completed_at,
            tas.completion_notes,
            tas.performance_rating,
            t.task_name,
            c.category_name,
            u_comp.full_name AS rated_by_name
        FROM task_assignments tas
        JOIN tasks t ON tas.task_id = t.task_id
        LEFT JOIN categories c ON t.category_id = c.category_id
        LEFT JOIN users u_comp ON tas.completed_by = u_comp.user_id
        WHERE tas.agent_id IN ({placeholders})
          AND tas.assignment_status IN ('COMPLETED', 'ASSIGNED')
        ORDER BY COALESCE(tas.completed_at, tas.assigned_at) DESC, tas.assignment_id DESC
        """,
        tuple(unique_ids),
    )

    ratings_acc = {aid: [] for aid in unique_ids}
    for raw in cursor.fetchall():
        aid = int(raw["agent_id"])
        entry = summary.get(aid)
        if not entry:
            continue
        if raw["assignment_status"] == "ASSIGNED":
            entry["active_assignments_count"] += 1
            continue
        if raw["assignment_status"] == "COMPLETED":
            entry["past_tasks_count"] += 1
            rating_val = float(raw["performance_rating"]) if raw.get("performance_rating") is not None else None
            if rating_val is not None:
                ratings_acc[aid].append(rating_val)
            if len(entry["past_tasks"]) < 10:
                completed_iso = (
                    raw["completed_at"].isoformat()
                    if raw.get("completed_at") and hasattr(raw["completed_at"], "isoformat")
                    else raw.get("completed_at")
                )
                entry["past_tasks"].append({
                    "assignment_id": raw["assignment_id"],
                    "task_id": raw["task_id"],
                    "task_name": raw["task_name"],
                    "category_name": raw.get("category_name"),
                    "completed_at": completed_iso,
                    "performance_rating": rating_val,
                    "completion_notes": raw.get("completion_notes"),
                    "rated_by_name": raw.get("rated_by_name"),
                })

    for aid, r_list in ratings_acc.items():
        if r_list:
            summary[aid]["rated_tasks_count"] = len(r_list)
            summary[aid]["average_rating"] = round(sum(r_list) / len(r_list), 1)

    return summary


def get_task_applicants(task_id):
    """
    Retrieve all applicants for a given task, including full agent profile,
    contact info, verification status, experience, certifications, topic results,
    Stage 1 deterministic eligibility status, and Stage 2 advisory task suitability score
    (computed strictly for Stage 1-eligible candidates).
    """
    conn = get_mysql_connection()
    if not conn:
        return []
    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                SELECT t.task_id, t.task_name, t.status, t.positions_count,
                       c.category_name, tr.minimum_competency, tr.minimum_experience_months,
                       tr.required_certification_id, tr.exam_required, t.exam_id,
                       e.passing_score AS exam_passing_score
                FROM tasks t
                JOIN categories c ON t.category_id = c.category_id
                LEFT JOIN task_requirements tr ON t.task_id = tr.task_id
                LEFT JOIN exams e ON t.exam_id = e.exam_id
                WHERE t.task_id = %s
            """, (task_id,))
            task = cursor.fetchone()
            if not task:
                return []

            # Retrieve configured assessment topics for this specific task (authoritative topic mapping)
            cursor.execute("""
                SELECT tat.topic_id, tat.is_mandatory, top.topic_name,
                       COALESCE(tat.passing_score, top.passing_score) AS passing_score,
                       top.description AS topic_description, top.estimated_minutes
                FROM task_assessment_topics tat
                JOIN assessment_topics top ON tat.topic_id = top.topic_id
                WHERE tat.task_id = %s AND top.status = 'ACTIVE'
                ORDER BY tat.topic_id
            """, (task_id,))
            configured_topic_rows = cursor.fetchall()
            configured_topics_map = {r["topic_id"]: r for r in configured_topic_rows}
            required_topic_ids = set(configured_topics_map.keys())

            # Fallback: if no explicit task_assessment_topics rows but exam_id exists and exam is required
            if not required_topic_ids and task.get("exam_id") and task.get("exam_required"):
                cursor.execute("""
                    SELECT DISTINCT eq.topic_id, 1 AS is_mandatory, top.topic_name, top.passing_score,
                           top.description AS topic_description, top.estimated_minutes
                    FROM exam_questions eq
                    JOIN assessment_topics top ON eq.topic_id = top.topic_id
                    WHERE eq.exam_id = %s AND top.status = 'ACTIVE'
                    ORDER BY eq.topic_id
                """, (task["exam_id"],))
                for r in cursor.fetchall():
                    configured_topics_map[r["topic_id"]] = r
                required_topic_ids = set(configured_topics_map.keys())

            # Map explicit task assessment topic thresholds into task specification
            if 3 in configured_topics_map:
                task["task_min_comm"] = float(configured_topics_map[3]["passing_score"])
            if 1 in configured_topics_map:
                task["task_min_prod"] = float(configured_topics_map[1]["passing_score"])
            if 2 in configured_topics_map:
                task["task_min_sales"] = float(configured_topics_map[2]["passing_score"])
            if 4 in configured_topics_map:
                task["task_min_cs"] = float(configured_topics_map[4]["passing_score"])

            # Retrieve all active assessment topics in the system for complete state classification
            cursor.execute("""
                SELECT topic_id, topic_name, passing_score, description, estimated_minutes
                FROM assessment_topics
                WHERE status = 'ACTIVE'
                ORDER BY topic_id
            """)
            all_system_topics = cursor.fetchall()

            cursor.execute("""
                SELECT 
                    ta.application_id,
                    ta.task_id,
                    ta.agent_id,
                    ta.status,
                    ta.applied_at,
                    ta.updated_at,
                    ta.assigned_at,
                    ta.assigned_by,
                    u_assign.full_name AS assigned_by_name,
                    ta.notes,
                    ta.live_check_status,
                    ta.live_check_scheduled_at,
                    ta.live_check_meeting_url,
                    ta.live_check_notes,
                    ta.live_check_verified_by,
                    ta.live_check_completed_at,
                    tas.assignment_id,
                    tas.assignment_status,
                    tas.eligibility_snapshot_json,
                    tas.start_date AS assignment_start_date,
                    tas.end_date AS assignment_end_date,
                    tas.assignment_instructions,
                    tas.contact_name AS assignment_contact_name,
                    tas.contact_email AS assignment_contact_email,
                    tas.contact_phone AS assignment_contact_phone,
                    tas.completed_at AS assignment_completed_at,
                    tas.completion_notes AS assignment_completion_notes,
                    tas.performance_rating AS assignment_performance_rating,
                    tas.cancelled_at AS assignment_cancelled_at,
                    tas.cancellation_reason AS assignment_cancellation_reason,
                    u.user_id,
                    u.full_name,
                    u.email,
                    a.phone,
                    a.experience_months,
                    a.status AS agent_status
                FROM task_applications ta
                JOIN agents a ON ta.agent_id = a.agent_id
                JOIN users u ON a.user_id = u.user_id
                LEFT JOIN users u_assign ON ta.assigned_by = u_assign.user_id
                LEFT JOIN (
                    SELECT t1.*
                    FROM task_assignments t1
                    INNER JOIN (
                        SELECT application_id, MAX(assignment_id) AS max_asg_id
                        FROM task_assignments
                        GROUP BY application_id
                    ) latest_asg ON t1.assignment_id = latest_asg.max_asg_id
                ) tas ON tas.application_id = ta.application_id
                WHERE ta.task_id = %s
                ORDER BY ta.applied_at DESC
            """, (task_id,))
            applicants = cursor.fetchall()
            past_summary_map = _get_agents_past_tasks_summary(
                cursor, [app["agent_id"] for app in applicants]
            )

            # Load all mandatory certifications for this task (task_certifications + legacy column)
            cursor.execute("""
                SELECT tc.certification_id, c.certification_name
                FROM task_certifications tc
                JOIN certifications c ON tc.certification_id = c.certification_id
                WHERE tc.task_id = %s AND tc.is_mandatory = 1
                ORDER BY tc.certification_id
            """, (task_id,))
            task_req_certs = list(cursor.fetchall())
            task_req_cert_ids = {r["certification_id"] for r in task_req_certs}
            if task.get("required_certification_id") and task["required_certification_id"] not in task_req_cert_ids:
                cursor.execute(
                    "SELECT certification_name FROM certifications WHERE certification_id = %s LIMIT 1",
                    (task["required_certification_id"],),
                )
                c_row = cursor.fetchone()
                task_req_certs.append({
                    "certification_id": task["required_certification_id"],
                    "certification_name": c_row["certification_name"] if c_row else f"Certification #{task['required_certification_id']}",
                })

            from src.task_suitability_inference import task_suitability_engine
            traceability_meta = task_suitability_engine.get_traceability_metadata()
            default_threshold = float(traceability_meta.get("applied_threshold", 0.60))
            synthetic_disclaimer = traceability_meta.get("synthetic_data_disclaimer", "")

            results = []
            logged_stage2_rows = False
            for app in applicants:
                user_id = app["user_id"]
                agent_id = app["agent_id"]
                agent_hist = past_summary_map.get(
                    agent_id,
                    {
                        "past_tasks_count": 0,
                        "rated_tasks_count": 0,
                        "average_rating": None,
                        "active_assignments_count": 0,
                        "past_tasks": [],
                    },
                )

                # 1. Check for non-destructive assessment reset in audit_logs
                cursor.execute("""
                    SELECT log_id, created_at FROM audit_logs 
                    WHERE user_id = %s AND action = 'ASSESSMENT_RESET_REQUESTED'
                    ORDER BY log_id DESC LIMIT 1
                """, (user_id,))
                reset_row = cursor.fetchone()
                reset_log_id = reset_row["log_id"] if reset_row else None

                cursor.execute("""
                    SELECT log_id FROM audit_logs
                    WHERE user_id = %s AND action = 'ASSESSMENT_COMPLETED'
                    ORDER BY log_id DESC LIMIT 1
                """, (user_id,))
                completed_row = cursor.fetchone()
                completed_log_id = completed_row["log_id"] if completed_row else None

                is_reset = bool(reset_log_id and (not completed_log_id or reset_log_id > completed_log_id))
                reset_time = reset_row["created_at"] if reset_row else None

                cursor.execute("""
                    SELECT predicted_competency, confidence, predicted_at
                    FROM ml_predictions
                    WHERE agent_id = %s
                    ORDER BY prediction_id DESC LIMIT 1
                """, (agent_id,))
                pred = cursor.fetchone()

                cursor.execute("""
                    SELECT c.certification_id, c.certification_name, ac.status, ac.expiry_date
                    FROM agent_certifications ac
                    JOIN certifications c ON ac.certification_id = c.certification_id
                    WHERE ac.agent_id = %s AND ac.status IN ('ACTIVE', 'VERIFIED')
                      AND (ac.expiry_date IS NULL OR ac.expiry_date >= CURDATE())
                """, (agent_id,))
                certs = cursor.fetchall()

                latest_score = None
                exam_passed = False
                if task.get("exam_id"):
                    cursor.execute("""
                        SELECT er.exam_result_id, er.assessment_score, er.passed, er.completed_at
                        FROM exam_results er
                        LEFT JOIN assessment_attempts att ON er.attempt_id = att.attempt_id
                        WHERE er.agent_id = %s AND er.exam_id = %s
                          AND (att.status IS NULL OR att.status = 'SUBMITTED')
                          AND (%s IS NULL OR er.completed_at >= %s)
                        ORDER BY er.completed_at DESC, er.exam_result_id DESC LIMIT 1
                    """, (agent_id, task["exam_id"], reset_time, reset_time))
                    er = cursor.fetchone()
                    if er and not is_reset:
                        latest_score = float(er["assessment_score"]) if er["assessment_score"] is not None else None
                        exam_passed = bool(er["passed"])
                else:
                    cursor.execute("""
                        SELECT atr.score, atr.passed, atr.completed_at
                        FROM agent_topic_results atr
                        LEFT JOIN assessment_attempts att ON atr.attempt_id = att.attempt_id
                        WHERE atr.agent_id = %s
                          AND (att.status IS NULL OR att.status = 'SUBMITTED')
                          AND (%s IS NULL OR atr.completed_at >= %s)
                        ORDER BY atr.completed_at DESC, atr.result_id DESC LIMIT 1
                    """, (agent_id, reset_time, reset_time))
                    atr = cursor.fetchone()
                    if atr and not is_reset:
                        latest_score = float(atr["score"]) if atr["score"] is not None else None
                        exam_passed = bool(atr["passed"])

                # 2. Strict Task-Specific Topic Retrieval:
                # Query ONLY the assessment topics configured for THIS task.
                # Exclude unrelated historical attempts, in-progress/invalidated attempts, and other agents.
                valid_task_topic_results = {}
                if required_topic_ids:
                    placeholders = ','.join(['%s'] * len(required_topic_ids))
                    cursor.execute(f"""
                        SELECT atr.result_id, atr.topic_id, atr.attempt_id, atr.score, atr.passed, atr.completed_at,
                               att.status AS attempt_status
                        FROM agent_topic_results atr
                        LEFT JOIN assessment_attempts att ON atr.attempt_id = att.attempt_id
                        WHERE atr.agent_id = %s
                          AND atr.topic_id IN ({placeholders})
                          AND (att.status IS NULL OR att.status = 'SUBMITTED')
                          AND (%s IS NULL OR atr.completed_at >= %s)
                        ORDER BY atr.completed_at DESC, atr.result_id DESC
                    """, [agent_id] + list(required_topic_ids) + [reset_time, reset_time])
                    for r in cursor.fetchall():
                        tid = r["topic_id"]
                        if tid not in valid_task_topic_results:
                            valid_task_topic_results[tid] = r

                # Confirmed assignments honor their verified assignment-time eligibility snapshot
                # so subsequent demo/audit reset requests never contradict assigned status.
                is_confirmed_assignment = bool(
                    app.get("status") == "Assigned"
                    and app.get("assignment_id")
                    and app.get("assignment_status") in ("ASSIGNED", "COMPLETED")
                )
                elig_snap = (
                    _parse_json_field(app.get("eligibility_snapshot_json"), {})
                    if is_confirmed_assignment
                    else {}
                )
                effective_reset = False if is_confirmed_assignment else is_reset
                if is_confirmed_assignment and isinstance(elig_snap, dict):
                    for snap_top in elig_snap.get("topic_results") or []:
                        snap_tid = snap_top.get("topic_id")
                        if snap_tid in required_topic_ids and snap_tid not in valid_task_topic_results:
                            valid_task_topic_results[snap_tid] = {
                                "result_id": snap_top.get("result_id"),
                                "topic_id": snap_tid,
                                "attempt_id": snap_top.get("attempt_id"),
                                "score": snap_top.get("score"),
                                "passed": 1 if snap_top.get("passed") else 0,
                                "completed_at": snap_top.get("completed_at"),
                                "attempt_status": "SUBMITTED",
                            }
                    if latest_score is None and valid_task_topic_results:
                        snap_scores = [
                            float(v["score"])
                            for v in valid_task_topic_results.values()
                            if v.get("score") is not None
                        ]
                        if snap_scores:
                            latest_score = round(sum(snap_scores) / len(snap_scores), 2)

                # 3. Explicit Competency Assessment States
                competency_states = {}
                topic_evaluations = []
                all_mandatory_topics_passed = True

                for sys_top in all_system_topics:
                    tid = sys_top["topic_id"]
                    tname = sys_top["topic_name"]
                    if tid not in required_topic_ids:
                        c_state = COMPETENCY_STATE_NOT_REQUIRED
                        c_score = None
                        c_passed = None
                        c_mand = False
                        c_threshold = float(sys_top["passing_score"])
                        c_attempt_id = None
                    else:
                        c_mand = bool(configured_topics_map[tid].get("is_mandatory", True))
                        c_threshold = float(configured_topics_map[tid]["passing_score"])
                        if effective_reset or tid not in valid_task_topic_results:
                            c_state = COMPETENCY_STATE_NOT_ASSESSED
                            c_score = None
                            c_passed = False
                            c_attempt_id = None
                            if c_mand:
                                all_mandatory_topics_passed = False
                        else:
                            top_res = valid_task_topic_results[tid]
                            c_score = float(top_res["score"]) if top_res["score"] is not None else None
                            c_attempt_id = top_res.get("attempt_id")
                            c_passed = bool(top_res["passed"]) and (c_score is not None and c_score >= c_threshold) and not effective_reset
                            if c_passed:
                                c_state = COMPETENCY_STATE_ASSESSED_AND_PASSED
                            else:
                                c_state = COMPETENCY_STATE_ASSESSED_AND_FAILED
                                if c_mand:
                                    all_mandatory_topics_passed = False

                    competency_states[tid] = {
                        "topic_id": tid,
                        "topic_name": tname,
                        "state": c_state,
                        "score": c_score,
                        "passed": c_passed,
                        "is_mandatory": c_mand,
                        "passing_score": c_threshold,
                        "attempt_id": c_attempt_id,
                    }
                    topic_evaluations.append(competency_states[tid])

                # 4. Stage 1 Deterministic Prerequisite Evaluation (Authoritative Gatekeeper)
                active_cert_ids = {c["certification_id"] for c in certs}
                missing_certifications = [
                    rc["certification_name"] for rc in task_req_certs if rc["certification_id"] not in active_cert_ids
                ]
                has_cert = len(missing_certifications) == 0

                min_exp = int(task.get("minimum_experience_months") or 0)
                agent_exp = _compute_verified_experience_months(cursor, agent_id, app.get("experience_months") or 0)
                meets_exp = agent_exp >= min_exp

                exam_req = bool(task.get("exam_required"))
                if exam_req:
                    if required_topic_ids:
                        has_assessment = all_mandatory_topics_passed and not effective_reset
                    elif task.get("exam_id"):
                        req_exam_threshold = float(task.get("exam_passing_score") or 70.0)
                        has_assessment = (
                            exam_passed
                            and not effective_reset
                            and latest_score is not None
                            and latest_score >= req_exam_threshold
                        )
                    else:
                        has_assessment = False
                else:
                    has_assessment = True
                assessment_passed = has_assessment

                unmet_requirements = []
                is_active_agent = app.get("agent_status", "ACTIVE") == "ACTIVE"
                if not is_active_agent:
                    unmet_requirements.append(f"Agent account is '{app.get('agent_status')}' (must be ACTIVE).")
                if not meets_exp:
                    unmet_requirements.append(
                        f"Verified experience is {agent_exp} month(s); {min_exp} month(s) required."
                    )
                for mcert in missing_certifications:
                    unmet_requirements.append(f"Missing verified mandatory certification: '{mcert}'.")
                if exam_req and not has_assessment:
                    if required_topic_ids:
                        for tid in sorted(required_topic_ids):
                            t_eval = competency_states.get(tid, {})
                            if t_eval.get("is_mandatory", True) and not t_eval.get("passed"):
                                if t_eval.get("score") is None:
                                    unmet_requirements.append(
                                        f"Mandatory assessment '{t_eval.get('topic_name')}' not completed (requires {float(t_eval.get('passing_score') or 70):.0f}%)."
                                    )
                                else:
                                    unmet_requirements.append(
                                        f"Mandatory assessment '{t_eval.get('topic_name')}' failed ({float(t_eval['score']):.0f}% < {float(t_eval.get('passing_score') or 70):.0f}% required)."
                                    )
                    else:
                        unmet_requirements.append("Required competency assessment not passed.")

                if is_confirmed_assignment and isinstance(elig_snap, dict) and elig_snap.get("all_mandatory_requirements_verified"):
                    has_cert = True
                    meets_exp = True
                    has_assessment = True
                    assessment_passed = True
                    unmet_requirements = []

                pred_comp = pred["predicted_competency"] if pred else "Unassessed"
                meets_comp = True
                meets_all = bool(has_cert and meets_exp and has_assessment and is_active_agent)

                # 5. Stage 2 Advisory Suitability Inference:
                # Evaluated strictly for Stage 1-eligible candidates.
                suitability_info = None
                stage2_status = "ineligible_not_scored"
                suitability_error = None

                task_topic_scores = {
                    tid: float(res["score"])
                    for tid, res in valid_task_topic_results.items()
                    if res.get("score") is not None
                }

                if meets_all:
                    try:
                        feat_dict = build_task_suitability_features(
                            agent_data=app,
                            task_data=task,
                            certs=certs,
                            topic_scores=task_topic_scores,
                            latest_score=latest_score if latest_score is not None else (
                                sum(task_topic_scores.values()) / len(task_topic_scores) if task_topic_scores else None
                            ),
                            strict=True,
                            required_topic_ids=required_topic_ids,
                        )
                        feat_dict["is_eligible"] = True
                        feat_dict["meets_prerequisites"] = True
                        feat_dict["applicant_id"] = app["agent_id"]
                        feat_dict["task_id"] = task_id
                        feat_dict["assessment_completeness_status"] = "complete"
                        feat_dict["competency_breakdown"] = topic_evaluations
                        suitability_info = task_suitability_engine.predict(feat_dict)
                        stage2_status = "scored"
                    except Exception as ex:
                        stage2_status = "error"
                        suitability_error = str(ex)
                        logger.warning(
                            f"Could not compute Stage 2 task suitability for eligible agent {agent_id} on task {task_id}: {ex}"
                        )

                if meets_all and suitability_info:
                    suitability_score = suitability_info.get("suitability_score")
                    suitability_percent = suitability_info.get("suitability_percent")
                    suitability_label = suitability_info.get("suitability_label")
                    advisory_tier = suitability_info.get("advisory_tier")
                    advisory_tier_code = suitability_info.get("advisory_tier_code")
                    suitability_class = suitability_info.get("predicted_class")
                    applied_threshold = suitability_info.get("applied_threshold", default_threshold)
                    engineered_features = suitability_info.get("engineered_features")
                    contributing_factors = suitability_info.get("contributing_factors", [])
                    model_trace = suitability_info.get("model_traceability", traceability_meta)
                    if suitability_score is not None:
                        if _record_stage2_inference_if_changed(
                            cursor,
                            app["application_id"],
                            task_id,
                            agent_id,
                            suitability_info,
                            model_trace,
                        ):
                            logged_stage2_rows = True
                elif not meets_all:
                    suitability_score = None
                    suitability_percent = None
                    suitability_label = "Ineligible — Stage 1 Gate Failed"
                    advisory_tier = "Ineligible — Stage 1 Gate Failed"
                    advisory_tier_code = "ineligible"
                    suitability_class = None
                    applied_threshold = default_threshold
                    engineered_features = None
                    contributing_factors = []
                    model_trace = traceability_meta
                else:
                    suitability_score = None
                    suitability_percent = None
                    suitability_label = "Score Unavailable"
                    advisory_tier = "Score Unavailable"
                    advisory_tier_code = "unavailable"
                    suitability_class = None
                    applied_threshold = default_threshold
                    engineered_features = None
                    contributing_factors = []
                    model_trace = traceability_meta

                results.append({
                    "application_id": app["application_id"],
                    "task_id": app["task_id"],
                    "agent_id": app["agent_id"],
                    "user_id": app["user_id"],
                    "full_name": app["full_name"],
                    "email": app["email"],
                    "phone": app["phone"],
                    "status": app["status"],
                    "applied_at": app["applied_at"].isoformat() if hasattr(app["applied_at"], "isoformat") else str(app["applied_at"]),
                    "updated_at": app["updated_at"].isoformat() if hasattr(app["updated_at"], "isoformat") else str(app["updated_at"]),
                    "assigned_at": app["assigned_at"].isoformat() if app.get("assigned_at") and hasattr(app["assigned_at"], "isoformat") else app.get("assigned_at"),
                    "assigned_by": app.get("assigned_by"),
                    "assigned_by_name": app.get("assigned_by_name"),
                    "assignment_id": app.get("assignment_id"),
                    "assignment_status": app.get("assignment_status"),
                    "assignment_start_date": app["assignment_start_date"].isoformat()[:10] if app.get("assignment_start_date") and hasattr(app["assignment_start_date"], "isoformat") else app.get("assignment_start_date"),
                    "assignment_end_date": app["assignment_end_date"].isoformat()[:10] if app.get("assignment_end_date") and hasattr(app["assignment_end_date"], "isoformat") else app.get("assignment_end_date"),
                    "assignment_instructions": app.get("assignment_instructions"),
                    "assignment_contact_name": app.get("assignment_contact_name"),
                    "assignment_contact_email": app.get("assignment_contact_email"),
                    "assignment_contact_phone": app.get("assignment_contact_phone"),
                    "assignment_completed_at": app["assignment_completed_at"].isoformat() if app.get("assignment_completed_at") and hasattr(app["assignment_completed_at"], "isoformat") else app.get("assignment_completed_at"),
                    "assignment_completion_notes": app.get("assignment_completion_notes"),
                    "assignment_performance_rating": float(app["assignment_performance_rating"]) if app.get("assignment_performance_rating") is not None else None,
                    "assignment_cancelled_at": app["assignment_cancelled_at"].isoformat() if app.get("assignment_cancelled_at") and hasattr(app["assignment_cancelled_at"], "isoformat") else app.get("assignment_cancelled_at"),
                    "assignment_cancellation_reason": app.get("assignment_cancellation_reason"),
                    "past_tasks_count": agent_hist["past_tasks_count"],
                    "rated_tasks_count": agent_hist["rated_tasks_count"],
                    "average_rating": agent_hist["average_rating"],
                    "active_assignments_count": agent_hist["active_assignments_count"],
                    "past_tasks": agent_hist["past_tasks"],
                    "notes": app["notes"],
                    "live_check_status": app.get("live_check_status") or "NOT_REQUESTED",
                    "live_check_scheduled_at": app["live_check_scheduled_at"].isoformat() if app.get("live_check_scheduled_at") and hasattr(app["live_check_scheduled_at"], "isoformat") else app.get("live_check_scheduled_at"),
                    "live_check_meeting_url": app.get("live_check_meeting_url"),
                    "live_check_notes": app.get("live_check_notes"),
                    "live_check_verified_by": app.get("live_check_verified_by"),
                    "live_check_completed_at": app["live_check_completed_at"].isoformat() if app.get("live_check_completed_at") and hasattr(app["live_check_completed_at"], "isoformat") else app.get("live_check_completed_at"),
                    "experience_months": agent_exp,
                    "certifications": [serialize_sql_row(c) for c in certs],
                    "declared_skills": (
                        lambda _sc: _sc.get("skills", [])
                    )(__import__("backend.skills_and_docs", fromlist=["get_agent_skills_and_categories"]).get_agent_skills_and_categories(agent_id=agent_id)),
                    "specialisations": (
                        lambda _sc: _sc.get("categories", [])
                    )(__import__("backend.skills_and_docs", fromlist=["get_agent_skills_and_categories"]).get_agent_skills_and_categories(agent_id=agent_id)),
                    "predicted_competency": pred_comp if pred else "Unassessed",
                    "confidence": float(pred["confidence"]) if pred and pred.get("confidence") is not None else None,
                    "latest_score": latest_score,
                    "assessment_passed": assessment_passed,
                    "meets_prerequisites": meets_all,
                    "unmet_requirements": unmet_requirements,
                    "missing_certifications": missing_certifications,
                    "prerequisites": {
                        "cert_met": has_cert,
                        "exp_met": meets_exp,
                        "comp_met": meets_comp,
                        "assessment_met": has_assessment
                    },
                    "competency_states": competency_states,
                    "topic_evaluations": topic_evaluations,
                    "required_topic_ids": list(required_topic_ids),
                    "configured_topics": [serialize_sql_row(r) for r in configured_topic_rows],
                    "stage2_status": stage2_status,
                    "model_version": model_trace.get("model_version", "3.0.0"),
                    "prediction_score": suitability_score,
                    "prediction_timestamp": suitability_info.get("prediction_timestamp") if suitability_info else None,
                    "feature_values": engineered_features,
                    "assessment_completeness_status": suitability_info.get("assessment_completeness_status", "complete") if suitability_info else ("complete" if has_assessment else "incomplete"),
                    "competency_breakdown": topic_evaluations,
                    "suitability_score": suitability_score,
                    "suitability_percent": suitability_percent,
                    "suitability_label": suitability_label,
                    "advisory_tier": advisory_tier,
                    "advisory_tier_code": advisory_tier_code,
                    "advisory_classification": advisory_tier,
                    "suitability_class": suitability_class,
                    "applied_threshold": applied_threshold,
                    "advisory_threshold": applied_threshold,
                    "engineered_features": engineered_features,
                    "contributing_factors": contributing_factors,
                    "model_traceability": model_trace,
                    "eligible_rank": None,
                    "suitability_error": suitability_error,
                    "is_advisory": True,
                    "synthetic_data_disclaimer": synthetic_disclaimer,
                    "suitability_disclaimer": (
                        "Advisory Task Suitability Score (Stage 2 LR v3, tau=0.60): "
                        "Administrator retains final assignment authority. "
                        "Trained on synthetic simulation data (Scenario B); not yet validated on real-world outcomes."
                    ),
                })

            # Compute 1-based advisory ranking strictly among Stage 1-eligible scored candidates
            eligible_scored = [
                r for r in results
                if r.get("meets_prerequisites") and r.get("suitability_score") is not None
            ]
            eligible_scored.sort(
                key=lambda r: (
                    float(r.get("suitability_score") or 0.0),
                    float(r.get("latest_score") or 0.0),
                    int(r.get("experience_months") or 0),
                    -int(r.get("application_id") or 0),
                ),
                reverse=True,
            )
            for idx, item in enumerate(eligible_scored, start=1):
                item["eligible_rank"] = idx

            if logged_stage2_rows:
                try:
                    conn.commit()
                except Exception as ce:
                    logger.warning(f"Non-fatal: failed committing stage2_inference_logs for task {task_id}: {ce}")

            return results
    except Exception as e:
        logger.error(f"Error fetching task applicants for task {task_id}: {e}")
        return []
    finally:
        conn.close()


APPLICATION_STATUS_TRANSITIONS = {
    "Application Submitted": ("Under Review", "Shortlisted", "Rejected"),
    "Under Review": ("Shortlisted", "Rejected"),
    "Shortlisted": ("Under Review", "Rejected"),
    # Terminal states: no further administrative status change through the generic route.
    "Assigned": (),
    "Rejected": (),
    "Withdrawn": (),
}


def _create_notification_tx(
    cursor,
    user_id,
    notification_type,
    title,
    message,
    action_url=None,
    related_task_id=None,
    related_application_id=None,
    related_assignment_id=None,
):
    """Insert an in-app notification row inside an open database transaction."""
    if not user_id:
        return None
    cursor.execute(
        """
        INSERT INTO notifications (
            user_id, notification_type, title, message, action_url,
            related_task_id, related_application_id, related_assignment_id,
            is_read, created_at
        ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 0, NOW())
        """,
        (
            int(user_id),
            notification_type,
            str(title)[:200],
            str(message),
            str(action_url)[:255] if action_url else None,
            related_task_id,
            related_application_id,
            related_assignment_id,
        ),
    )
    return cursor.lastrowid


def update_task_application_status(application_id, status, notes=None, admin_user_id=None):
    """
    Update application lifecycle status with audit logging.

    Administrative review transitions only (Under Review, Shortlisted, Rejected).
    Assignment must go through assign_task_application, which rechecks eligibility.
    Terminal applications (Assigned, Rejected, Withdrawn) cannot be changed here.
    """
    if status == "Assigned":
        raise ValueError("Applications can only be assigned through the assignment action, which rechecks eligibility.")
    if status == "Withdrawn":
        raise ValueError("Withdrawal is an agent action and cannot be set through the administrator review route.")
    valid_statuses = ("Under Review", "Shortlisted", "Rejected")
    if status not in valid_statuses:
        raise ValueError(f"Invalid application status: '{status}'. Allowed statuses: {', '.join(valid_statuses)}")

    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable.")
    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                SELECT ta.application_id, ta.task_id, ta.agent_id, ta.status,
                       t.task_name, a.user_id
                FROM task_applications ta
                JOIN tasks t ON ta.task_id = t.task_id
                JOIN agents a ON ta.agent_id = a.agent_id
                WHERE ta.application_id = %s
                FOR UPDATE
            """, (application_id,))
            app = cursor.fetchone()
            if not app:
                raise ValueError(f"Application {application_id} not found.")

            allowed_next = APPLICATION_STATUS_TRANSITIONS.get(app["status"], ())
            if status not in allowed_next:
                raise ValueError(
                    f"Cannot change application from '{app['status']}' to '{status}'."
                )

            cursor.execute("""
                UPDATE task_applications
                SET status = %s,
                    notes = COALESCE(%s, notes),
                    updated_at = NOW()
                WHERE application_id = %s
            """, (status, notes, application_id))

            cursor.execute("""
                INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                VALUES (%s, 'TASK_APPLICATION_STATUS_UPDATED', 'task_applications', %s, %s, NOW())
            """, (admin_user_id or 1, application_id, json.dumps({
                "application_id": application_id,
                "previous_status": app["status"],
                "new_status": status,
                "notes": notes
            })))

            status_notif_map = {
                "Under Review": (
                    "APPLICATION_UNDER_REVIEW",
                    f"Application Under Review: {app['task_name']}",
                    f"A Workforce Officer is reviewing your application for '{app['task_name']}'.",
                ),
                "Shortlisted": (
                    "APPLICATION_SHORTLISTED",
                    f"Application Shortlisted: {app['task_name']}",
                    f"Your application for '{app['task_name']}' has been shortlisted for final selection.",
                ),
                "Rejected": (
                    "APPLICATION_REJECTED",
                    f"Application Not Selected: {app['task_name']}",
                    f"Your application for '{app['task_name']}' was not selected for assignment.",
                ),
            }
            notif_type, notif_title, notif_msg = status_notif_map[status]
            _create_notification_tx(
                cursor,
                app["user_id"],
                notif_type,
                notif_title,
                notif_msg,
                action_url="/dashboard?tab=applications",
                related_task_id=app["task_id"],
                related_application_id=application_id,
            )

        conn.commit()
        return {"application_id": application_id, "status": status, "notes": notes}
    except Exception as e:
        conn.rollback()
        logger.error(f"Error updating task application {application_id}: {e}")
        raise
    finally:
        conn.close()


def schedule_application_live_check(application_id, scheduled_at, meeting_url, notes=None, admin_user_id=None):
    """
    Schedule an optional Post-Shortlist Live Verification check for a task application.
    Promotes 'Application Submitted' or 'Under Review' applications to 'Shortlisted'.
    """
    if not scheduled_at or not str(scheduled_at).strip():
        raise ValueError("Scheduled date and time is required.")
    cleaned_url = (meeting_url or "").strip()
    if not (cleaned_url.startswith("https://") or cleaned_url.startswith("http://")):
        raise ValueError("A valid meeting URL starting with http:// or https:// is required.")

    # Normalize HTML datetime-local format ('YYYY-MM-DDTHH:MM') to MySQL DATETIME ('YYYY-MM-DD HH:MM:SS')
    sched_str = str(scheduled_at).strip().replace("T", " ")
    if len(sched_str) == 16:
        sched_str = f"{sched_str}:00"

    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable.")
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                "SELECT application_id, task_id, agent_id, status FROM task_applications WHERE application_id = %s FOR UPDATE",
                (application_id,),
            )
            app = cursor.fetchone()
            if not app:
                raise ValueError(f"Application {application_id} not found.")
            if app["status"] in ("Assigned", "Rejected", "Withdrawn"):
                raise ValueError(f"Cannot schedule live check for application in terminal status '{app['status']}'.")

            new_status = "Shortlisted" if app["status"] in ("Application Submitted", "Under Review") else app["status"]
            cursor.execute(
                """
                UPDATE task_applications
                SET status = %s,
                    live_check_status = 'SCHEDULED',
                    live_check_scheduled_at = %s,
                    live_check_meeting_url = %s,
                    live_check_notes = %s,
                    updated_at = NOW()
                WHERE application_id = %s
                """,
                (new_status, sched_str, cleaned_url, notes, application_id),
            )
            cursor.execute(
                """
                INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                VALUES (%s, 'LIVE_VERIFICATION_SCHEDULED', 'task_applications', %s, %s, NOW())
                """,
                (
                    admin_user_id or 1,
                    application_id,
                    json.dumps({
                        "application_id": application_id,
                        "task_id": app["task_id"],
                        "agent_id": app["agent_id"],
                        "previous_status": app["status"],
                        "new_status": new_status,
                        "live_check_scheduled_at": sched_str,
                        "live_check_meeting_url": cleaned_url,
                        "notes": notes,
                    }),
                ),
            )

        conn.commit()
        return {
            "application_id": application_id,
            "status": new_status,
            "live_check_status": "SCHEDULED",
            "live_check_scheduled_at": sched_str,
            "live_check_meeting_url": cleaned_url,
            "live_check_notes": notes,
        }
    except Exception as e:
        conn.rollback()
        logger.error(f"Error scheduling live verification for application {application_id}: {e}")
        raise
    finally:
        conn.close()


def complete_application_live_check(application_id, outcome, notes=None, admin_user_id=None):
    """
    Record the outcome ('PASSED' or 'FAILED') of a Post-Shortlist Live Verification check.
    If 'FAILED', automatically transitions application status to 'Rejected'.
    """
    if outcome not in ("PASSED", "FAILED"):
        raise ValueError("Outcome must be 'PASSED' or 'FAILED'.")

    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable.")
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                "SELECT application_id, task_id, agent_id, status, live_check_status FROM task_applications WHERE application_id = %s FOR UPDATE",
                (application_id,),
            )
            app = cursor.fetchone()
            if not app:
                raise ValueError(f"Application {application_id} not found.")
            if app["status"] in ("Assigned", "Rejected", "Withdrawn"):
                raise ValueError(f"Cannot record live check for application in terminal status '{app['status']}'.")

            new_status = "Rejected" if outcome == "FAILED" else app["status"]
            cursor.execute(
                """
                UPDATE task_applications
                SET status = %s,
                    live_check_status = %s,
                    live_check_notes = COALESCE(%s, live_check_notes),
                    live_check_verified_by = %s,
                    live_check_completed_at = NOW(),
                    updated_at = NOW()
                WHERE application_id = %s
                """,
                (new_status, outcome, notes, admin_user_id, application_id),
            )
            cursor.execute(
                """
                INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                VALUES (%s, 'LIVE_VERIFICATION_COMPLETED', 'task_applications', %s, %s, NOW())
                """,
                (
                    admin_user_id or 1,
                    application_id,
                    json.dumps({
                        "application_id": application_id,
                        "task_id": app["task_id"],
                        "agent_id": app["agent_id"],
                        "outcome": outcome,
                        "new_status": new_status,
                        "notes": notes,
                    }),
                ),
            )

        conn.commit()
        return {
            "application_id": application_id,
            "status": new_status,
            "live_check_status": outcome,
            "live_check_notes": notes,
        }
    except Exception as e:
        conn.rollback()
        logger.error(f"Error completing live verification for application {application_id}: {e}")
        raise
    finally:
        conn.close()


def _normalize_optional_date(raw_val, field_name):
    """Parse optional YYYY-MM-DD / ISO date string into a Python date or None."""
    if raw_val is None:
        return None
    if isinstance(raw_val, datetime):
        return raw_val.date()
    if isinstance(raw_val, date):
        return raw_val
    text = str(raw_val).strip()
    if not text:
        return None
    date_part = text.split("T")[0]
    try:
        return datetime.strptime(date_part, "%Y-%m-%d").date()
    except ValueError:
        raise ValueError(f"Invalid date format for {field_name}: expected YYYY-MM-DD.")


def assign_task_application(application_id, admin_user_id, override_reason=None, assignment_data=None):
    """
    Formally assign an eligible applicant to a task using transactional row locking.
    Enforces the authoritative Stage 1 deterministic eligibility engine (never overridable).
    Persists a confirmed `task_assignments` record with immutable original task &
    eligibility snapshots alongside `task_applications` status = 'Assigned'.
    Respects tasks.positions_count:
      - Keeps task ACTIVE while remaining positions > 0.
      - Transitions task to IN_PROGRESS once all required positions are filled.
      - Never marks a task COMPLETED upon assignment.
    """
    payload = assignment_data or {}
    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable.")
    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                SELECT ta.application_id, ta.task_id, ta.agent_id, ta.status AS app_status,
                       t.task_name, t.status AS task_status, t.positions_count, t.start_date AS task_start_date,
                       u.user_id, u.full_name, a.experience_months
                FROM task_applications ta
                JOIN tasks t ON ta.task_id = t.task_id
                JOIN agents a ON ta.agent_id = a.agent_id
                JOIN users u ON a.user_id = u.user_id
                WHERE ta.application_id = %s
                FOR UPDATE
            """, (application_id,))
            app_row = cursor.fetchone()
            if not app_row:
                raise ValueError(f"Application {application_id} not found.")

            task_id = app_row["task_id"]
            agent_id = app_row["agent_id"]
            agent_user_id = app_row["user_id"]

            # Lock the parent task row to serialize concurrent assignments
            cursor.execute("SELECT status, positions_count, start_date FROM tasks WHERE task_id = %s FOR UPDATE", (task_id,))
            task_lock = cursor.fetchone()
            if not task_lock:
                raise ValueError(f"Task {task_id} not found.")

            current_task_status = task_lock["status"]
            positions_count = max(1, int(task_lock["positions_count"] or 1))

            if current_task_status != "ACTIVE":
                raise ValueError(f"Cannot assign task: Task is currently in '{current_task_status}' status.")

            if app_row["app_status"] == "Assigned":
                raise ValueError("Duplicate assignment blocked: Applicant is already assigned to this task.")

            if app_row["app_status"] not in ("Application Submitted", "Under Review", "Shortlisted"):
                raise ValueError(f"Cannot assign: application is '{app_row['app_status']}' and is not assignable.")

            # Prevent duplicate active assignment for same agent and task
            cursor.execute(
                """
                SELECT assignment_id FROM task_assignments
                WHERE agent_id = %s AND task_id = %s AND assignment_status = 'ASSIGNED'
                FOR UPDATE
                """,
                (agent_id, task_id),
            )
            if cursor.fetchone():
                raise ValueError("Duplicate assignment blocked: Agent already has an active assignment for this task.")

            cursor.execute(
                """
                SELECT COUNT(*) AS cnt FROM task_assignments
                WHERE task_id = %s AND assignment_status = 'ASSIGNED'
                FOR UPDATE
                """,
                (task_id,),
            )
            current_assigned = int((cursor.fetchone() or {}).get("cnt") or 0)
            if current_assigned >= positions_count:
                raise ValueError(f"Cannot assign task: All {positions_count} required position(s) are already filled.")

            # Authoritative Stage 1 Deterministic Eligibility Enforcement (cannot be bypassed)
            eligibility = evaluate_agent_task_eligibility(cursor, agent_id, agent_user_id, task_id)
            if not eligibility["is_eligible"]:
                reasons = "; ".join(eligibility["unmet_requirements"]) or "Mandatory task requirements not satisfied."
                raise EligibilityViolationError(
                    f"Cannot assign task: Agent does not satisfy all mandatory requirements ({reasons})",
                    unmet_requirements=eligibility["unmet_requirements"],
                    eligibility=eligibility,
                )

            # Validate optional assignment terms & dates
            start_date = (
                _normalize_optional_date(payload.get("start_date"), "start_date")
                if "start_date" in payload and payload.get("start_date") not in (None, "")
                else _normalize_optional_date(task_lock.get("start_date"), "start_date")
            )
            end_date = _normalize_optional_date(payload.get("end_date"), "end_date")
            if start_date and end_date and end_date < start_date:
                raise ValueError("Assignment end_date cannot be earlier than start_date.")

            instructions = str(payload.get("assignment_instructions") or "").strip() or None
            assignment_terms = payload.get("assignment_terms")
            if assignment_terms is not None and not isinstance(assignment_terms, dict):
                raise ValueError("assignment_terms must be a JSON object.")

            # Resolve officer contact details (explicit payload overrides officer profile defaults)
            cursor.execute("SELECT full_name, email FROM users WHERE user_id = %s LIMIT 1", (admin_user_id,))
            officer_row = cursor.fetchone() or {}
            contact_name = str(payload.get("contact_name") or officer_row.get("full_name") or "").strip()[:150] or None
            contact_email = str(payload.get("contact_email") or officer_row.get("email") or "").strip()[:150] or None
            contact_phone = str(payload.get("contact_phone") or "").strip()[:50] or None

            task_snapshot = _build_task_spec_snapshot(cursor, task_id)
            eligibility_snapshot = {
                "verified_at": datetime.now().isoformat(),
                "verified_by_user_id": admin_user_id,
                "agent_experience_months": eligibility["agent_experience_months"],
                "minimum_experience_months": eligibility["minimum_experience_months"],
                "verified_certifications": eligibility["verified_certifications"],
                "certification_checks": eligibility["certification_checks"],
                "topic_results": eligibility["required_topics"],
                "all_mandatory_requirements_verified": True,
            }

            cursor.execute(
                """
                INSERT INTO task_assignments (
                    application_id, task_id, agent_id, assigned_by,
                    assignment_status, assigned_at, start_date, end_date,
                    assignment_instructions, contact_name, contact_email, contact_phone,
                    assignment_terms_json, original_task_snapshot_json, eligibility_snapshot_json
                ) VALUES (
                    %s, %s, %s, %s,
                    'ASSIGNED', NOW(), %s, %s,
                    %s, %s, %s, %s,
                    %s, %s, %s
                )
                """,
                (
                    application_id,
                    task_id,
                    agent_id,
                    admin_user_id,
                    start_date,
                    end_date,
                    instructions,
                    contact_name,
                    contact_email,
                    contact_phone,
                    json.dumps(assignment_terms, default=str) if assignment_terms else None,
                    json.dumps(task_snapshot, default=str),
                    json.dumps(eligibility_snapshot, default=str),
                ),
            )
            assignment_id = cursor.lastrowid

            cursor.execute("""
                UPDATE task_applications
                SET status = 'Assigned',
                    assigned_at = NOW(),
                    assigned_by = %s,
                    updated_at = NOW()
                WHERE application_id = %s
            """, (admin_user_id, application_id))

            cursor.execute("SELECT assigned_at FROM task_assignments WHERE assignment_id = %s LIMIT 1", (assignment_id,))
            asg_ts_row = cursor.fetchone() or {}
            assigned_at_iso = (
                asg_ts_row["assigned_at"].isoformat()
                if hasattr(asg_ts_row.get("assigned_at"), "isoformat")
                else str(asg_ts_row.get("assigned_at") or datetime.now().isoformat())
            )

            new_assigned_count = current_assigned + 1
            remaining_positions = max(0, positions_count - new_assigned_count)
            new_task_status = "IN_PROGRESS" if new_assigned_count >= positions_count else "ACTIVE"

            if new_task_status != current_task_status:
                cursor.execute("""
                    UPDATE tasks
                    SET status = %s, updated_at = NOW()
                    WHERE task_id = %s
                """, (new_task_status, task_id))

            suitability_score = None
            model_ver = "3.0.0"
            advisory_tau = 0.60
            try:
                applicants = get_task_applicants(task_id)
                matched = next((a for a in applicants if a.get("application_id") == application_id), None)
                if matched:
                    suitability_score = matched.get("suitability_score")
                    model_ver = matched.get("model_version", "3.0.0")
                    advisory_tau = matched.get("advisory_threshold", 0.60)
            except Exception:
                pass

            admin_decision = "ASSIGNED_WITH_OVERRIDE" if override_reason else "ASSIGNED"

            cursor.execute("""
                INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                VALUES (%s, 'TASK_APPLICATION_ASSIGNED', 'task_applications', %s, %s, NOW())
            """, (admin_user_id, application_id, json.dumps({
                "assignment_id": assignment_id,
                "application_id": application_id,
                "task_id": task_id,
                "task_name": app_row["task_name"],
                "assigned_agent_id": agent_id,
                "assigned_agent_name": app_row["full_name"],
                "status": "Assigned",
                "assignment_status": "ASSIGNED",
                "eligibility_verified": True,
                "task_status": new_task_status,
                "assigned_count": new_assigned_count,
                "positions_count": positions_count,
                "remaining_positions": remaining_positions,
                "model_version": model_ver,
                "prediction_score": suitability_score,
                "advisory_threshold": advisory_tau,
                "administrator_decision": admin_decision,
                "override_reason": override_reason,
            })))

            _create_notification_tx(
                cursor,
                agent_user_id,
                "TASK_ASSIGNED",
                f"Task Assigned: {app_row['task_name']}",
                (
                    f"You have been formally assigned to '{app_row['task_name']}'. "
                    "Review deliverables, schedule, and assignment instructions before starting."
                ),
                action_url=f"/assignments/{assignment_id}",
                related_task_id=task_id,
                related_application_id=application_id,
                related_assignment_id=assignment_id,
            )

        conn.commit()
        return {
            "assignment_id": assignment_id,
            "application_id": application_id,
            "task_id": task_id,
            "agent_id": agent_id,
            "status": "Assigned",
            "assignment_status": "ASSIGNED",
            "assigned_at": assigned_at_iso,
            "start_date": start_date.isoformat() if start_date else None,
            "end_date": end_date.isoformat() if end_date else None,
            "task_status": new_task_status,
            "assigned_count": new_assigned_count,
            "positions_count": positions_count,
            "remaining_positions": remaining_positions,
        }
    except Exception as e:
        conn.rollback()
        logger.error(f"Error assigning task application {application_id}: {e}")
        raise
    finally:
        conn.close()


def _cancel_assignment_tx(cursor, application_id, admin_user_id, reason=None):
    """Shared transactional cancellation logic for an active assignment."""
    cursor.execute("""
        SELECT ta.application_id, ta.task_id, ta.agent_id, ta.status AS app_status,
               t.task_name, t.status AS task_status, t.positions_count,
               a.user_id
        FROM task_applications ta
        JOIN tasks t ON ta.task_id = t.task_id
        JOIN agents a ON ta.agent_id = a.agent_id
        WHERE ta.application_id = %s
        FOR UPDATE
    """, (application_id,))
    app_row = cursor.fetchone()
    if not app_row:
        raise ValueError(f"Application {application_id} not found.")

    task_id = app_row["task_id"]
    cursor.execute("SELECT status, positions_count FROM tasks WHERE task_id = %s FOR UPDATE", (task_id,))
    task_row = cursor.fetchone()
    positions_count = max(1, int((task_row or {}).get("positions_count") or 1))

    cursor.execute(
        """
        SELECT assignment_id, assignment_status
        FROM task_assignments
        WHERE application_id = %s AND assignment_status = 'ASSIGNED'
        ORDER BY assignment_id DESC
        FOR UPDATE
        """,
        (application_id,),
    )
    active_asg = cursor.fetchone()
    if app_row["app_status"] != "Assigned" and not active_asg:
        raise ValueError(f"Application {application_id} is not currently assigned.")

    if active_asg:
        cursor.execute(
            """
            UPDATE task_assignments
            SET assignment_status = 'CANCELLED',
                cancelled_at = NOW(),
                cancelled_by = %s,
                cancellation_reason = %s
            WHERE assignment_id = %s
            """,
            (admin_user_id, reason, active_asg["assignment_id"]),
        )

    cursor.execute("""
        UPDATE task_applications
        SET status = 'Shortlisted',
            assigned_at = NULL,
            assigned_by = NULL,
            updated_at = NOW()
        WHERE application_id = %s
    """, (application_id,))

    cursor.execute(
        "SELECT COUNT(*) AS cnt FROM task_assignments WHERE task_id = %s AND assignment_status = 'ASSIGNED'",
        (task_id,),
    )
    assigned_count = int((cursor.fetchone() or {}).get("cnt") or 0)
    new_task_status = task_row["status"]
    if task_row["status"] == "IN_PROGRESS" and assigned_count < positions_count:
        new_task_status = "ACTIVE"
        cursor.execute("UPDATE tasks SET status = 'ACTIVE', updated_at = NOW() WHERE task_id = %s", (task_id,))

    cursor.execute("""
        INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
        VALUES (%s, 'TASK_ASSIGNMENT_CANCELLED', 'task_applications', %s, %s, NOW())
    """, (admin_user_id, application_id, json.dumps({
        "assignment_id": active_asg["assignment_id"] if active_asg else None,
        "application_id": application_id,
        "task_id": task_id,
        "agent_id": app_row["agent_id"],
        "assignment_status": "CANCELLED",
        "new_application_status": "Shortlisted",
        "new_task_status": new_task_status,
        "assigned_count": assigned_count,
        "positions_count": positions_count,
        "reason": reason,
    })))

    cancelled_assignment_id = active_asg["assignment_id"] if active_asg else None
    cleaned_reason = str(reason or "").strip()
    cancel_msg = (
        f"Your assignment for '{app_row['task_name']}' was cancelled. Reason: {cleaned_reason}"
        if cleaned_reason
        else f"Your assignment for '{app_row['task_name']}' was cancelled by a Workforce Officer."
    )
    _create_notification_tx(
        cursor,
        app_row["user_id"],
        "ASSIGNMENT_CANCELLED",
        f"Assignment Cancelled: {app_row['task_name']}",
        cancel_msg,
        action_url=f"/assignments/{cancelled_assignment_id}" if cancelled_assignment_id else "/dashboard?tab=applications",
        related_task_id=task_id,
        related_application_id=application_id,
        related_assignment_id=cancelled_assignment_id,
    )

    return {
        "assignment_id": cancelled_assignment_id,
        "application_id": application_id,
        "task_id": task_id,
        "status": "Shortlisted",
        "assignment_status": "CANCELLED",
        "task_status": new_task_status,
        "assigned_count": assigned_count,
        "positions_count": positions_count,
        "remaining_positions": max(0, positions_count - assigned_count),
    }


def unassign_task_application(application_id, admin_user_id, reason=None):
    """
    Cancel an assignment for a task application (e.g. for authorised reassignment).
    Marks `task_assignments.assignment_status = 'CANCELLED'`, transitions application
    back to 'Shortlisted', clears assigned_at/assigned_by on `task_applications`,
    and reopens an IN_PROGRESS task to ACTIVE if positions become available.
    """
    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable.")
    try:
        with conn.cursor() as cursor:
            res = _cancel_assignment_tx(cursor, application_id, admin_user_id, reason=reason)
        conn.commit()
        return res
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def cancel_task_assignment(assignment_id, admin_user_id, reason=None):
    """Cancel an active assignment by `assignment_id` cleanly and reopen open positions."""
    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable.")
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                "SELECT assignment_id, application_id, assignment_status FROM task_assignments WHERE assignment_id = %s FOR UPDATE",
                (assignment_id,),
            )
            asg = cursor.fetchone()
            if not asg:
                raise ValueError(f"Assignment {assignment_id} not found.")
            if asg["assignment_status"] != "ASSIGNED":
                raise ValueError(f"Cannot cancel assignment in status '{asg['assignment_status']}'.")
            res = _cancel_assignment_tx(cursor, asg["application_id"], admin_user_id, reason=reason)
        conn.commit()
        return res
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def complete_task_assignment(assignment_id, admin_user_id, completion_notes=None, performance_rating=None):
    """Mark an active `ASSIGNED` task assignment as `COMPLETED` with optional 1.0-5.0 performance rating."""
    parsed_rating = None
    if performance_rating is not None and str(performance_rating).strip() != "":
        try:
            parsed_rating = round(float(performance_rating), 1)
        except (TypeError, ValueError):
            raise ValueError("Performance rating must be between 1.0 and 5.0.")
        if parsed_rating < 1.0 or parsed_rating > 5.0:
            raise ValueError("Performance rating must be between 1.0 and 5.0.")

    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable.")
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT tas.assignment_id, tas.application_id, tas.task_id, tas.agent_id, tas.assignment_status,
                       t.task_name, a.user_id
                FROM task_assignments tas
                JOIN tasks t ON tas.task_id = t.task_id
                JOIN agents a ON tas.agent_id = a.agent_id
                WHERE tas.assignment_id = %s
                FOR UPDATE
                """,
                (assignment_id,),
            )
            asg = cursor.fetchone()
            if not asg:
                raise ValueError(f"Assignment {assignment_id} not found.")
            if asg["assignment_status"] != "ASSIGNED":
                raise ValueError(f"Cannot complete assignment in status '{asg['assignment_status']}'.")

            cleaned_notes = str(completion_notes or "").strip() or None
            cursor.execute(
                """
                UPDATE task_assignments
                SET assignment_status = 'COMPLETED',
                    completed_at = NOW(),
                    completed_by = %s,
                    completion_notes = %s,
                    performance_rating = %s
                WHERE assignment_id = %s
                """,
                (admin_user_id, cleaned_notes, parsed_rating, assignment_id),
            )
            cursor.execute(
                """
                INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                VALUES (%s, 'TASK_ASSIGNMENT_COMPLETED', 'task_assignments', %s, %s, NOW())
                """,
                (admin_user_id, assignment_id, json.dumps({
                    "assignment_id": assignment_id,
                    "application_id": asg["application_id"],
                    "task_id": asg["task_id"],
                    "agent_id": asg["agent_id"],
                    "assignment_status": "COMPLETED",
                    "completion_notes": cleaned_notes,
                    "performance_rating": parsed_rating,
                })),
            )
            comp_msg = (
                f"Your assignment for '{asg['task_name']}' has been marked completed (Rating: {parsed_rating:.1f}/5.0)."
                if parsed_rating is not None
                else f"Your assignment for '{asg['task_name']}' has been marked completed."
            )
            _create_notification_tx(
                cursor,
                asg["user_id"],
                "ASSIGNMENT_COMPLETED",
                f"Assignment Completed: {asg['task_name']}",
                comp_msg,
                action_url=f"/assignments/{assignment_id}",
                related_task_id=asg["task_id"],
                related_application_id=asg["application_id"],
                related_assignment_id=assignment_id,
            )
        conn.commit()
        return {
            "assignment_id": assignment_id,
            "application_id": asg["application_id"],
            "task_id": asg["task_id"],
            "agent_id": asg["agent_id"],
            "assignment_status": "COMPLETED",
            "completion_notes": cleaned_notes,
            "performance_rating": parsed_rating,
        }
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def get_admin_all_assignments(status_filter=None):
    """
    Retrieve all task assignments across every task for Workforce Officers,
    ordered with active ASSIGNED items first, then COMPLETED, then CANCELLED.
    """
    conn = get_mysql_connection()
    if not conn:
        return []
    try:
        with conn.cursor() as cursor:
            where_clause = ""
            params = []
            if status_filter and str(status_filter).strip().upper() in ("ASSIGNED", "COMPLETED", "CANCELLED"):
                where_clause = "WHERE tas.assignment_status = %s"
                params.append(str(status_filter).strip().upper())

            cursor.execute(
                f"""
                SELECT
                    tas.assignment_id, tas.application_id, tas.task_id, tas.agent_id,
                    tas.assigned_by, tas.assignment_status, tas.assigned_at,
                    tas.start_date, tas.end_date, tas.assignment_instructions,
                    tas.contact_name, tas.contact_email, tas.contact_phone,
                    tas.completed_at, tas.completed_by, tas.completion_notes,
                    tas.performance_rating,
                    tas.cancelled_at, tas.cancelled_by, tas.cancellation_reason,
                    u.full_name AS agent_name, u.email AS agent_email,
                    u_by.full_name AS assigned_by_name,
                    u_comp.full_name AS completed_by_name,
                    t.task_name, t.status AS task_status, t.expected_duration,
                    t.payment_type, t.currency, t.hourly_rate_min, t.hourly_rate_max,
                    t.fixed_budget, t.compensation_amount,
                    c.category_name
                FROM task_assignments tas
                JOIN tasks t ON tas.task_id = t.task_id
                LEFT JOIN categories c ON t.category_id = c.category_id
                JOIN agents a ON tas.agent_id = a.agent_id
                JOIN users u ON a.user_id = u.user_id
                LEFT JOIN users u_by ON tas.assigned_by = u_by.user_id
                LEFT JOIN users u_comp ON tas.completed_by = u_comp.user_id
                {where_clause}
                ORDER BY
                    CASE tas.assignment_status
                        WHEN 'ASSIGNED' THEN 0
                        WHEN 'COMPLETED' THEN 1
                        ELSE 2
                    END,
                    COALESCE(tas.completed_at, tas.assigned_at) DESC,
                    tas.assignment_id DESC
                """,
                tuple(params),
            )
            results = []
            for raw in cursor.fetchall():
                item = serialize_sql_row(raw)
                item["assignment_reference"] = f"VM-ASG-{int(item['assignment_id']):04d}"
                item["performance_rating"] = (
                    float(item["performance_rating"])
                    if item.get("performance_rating") is not None
                    else None
                )
                item["payout"] = _format_task_payout(
                    item.get("payment_type") or "Fixed Budget",
                    item.get("currency") or "KES",
                    item.get("hourly_rate_min"),
                    item.get("hourly_rate_max"),
                    item.get("fixed_budget"),
                    item.get("compensation_amount"),
                )
                results.append(item)
            return results
    except Exception as e:
        logger.error(f"Error loading all admin assignments: {e}")
        return []
    finally:
        conn.close()


def get_admin_task_assignments(task_id):
    """Retrieve all assignment records (ASSIGNED/COMPLETED/CANCELLED) for a task for Workforce Officers."""
    conn = get_mysql_connection()
    if not conn:
        return []
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT
                    tas.assignment_id, tas.application_id, tas.task_id, tas.agent_id,
                    tas.assigned_by, tas.assignment_status, tas.assigned_at,
                    tas.start_date, tas.end_date, tas.assignment_instructions,
                    tas.contact_name, tas.contact_email, tas.contact_phone,
                    tas.completed_at, tas.completed_by, tas.completion_notes,
                    tas.performance_rating,
                    tas.cancelled_at, tas.cancelled_by, tas.cancellation_reason,
                    u.full_name AS agent_name, u.email AS agent_email,
                    u_by.full_name AS assigned_by_name
                FROM task_assignments tas
                JOIN agents a ON tas.agent_id = a.agent_id
                JOIN users u ON a.user_id = u.user_id
                LEFT JOIN users u_by ON tas.assigned_by = u_by.user_id
                WHERE tas.task_id = %s
                ORDER BY tas.assigned_at DESC, tas.assignment_id DESC
                """,
                (task_id,),
            )
            return [serialize_sql_row(r) for r in cursor.fetchall()]
    except Exception as e:
        logger.error(f"Error loading assignments for task {task_id}: {e}")
        return []
    finally:
        conn.close()


def withdraw_agent_application(user_id, application_id):
    """
    Allow an agent to withdraw their own application.
    If the application was Assigned and the task was IN_PROGRESS, reopens the task to ACTIVE.
    """
    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable.")
    try:
        with conn.cursor() as cursor:
            cursor.execute("SELECT agent_id FROM agents WHERE user_id = %s LIMIT 1", (user_id,))
            agent_row = cursor.fetchone()
            if not agent_row:
                raise ValueError("Agent profile not found.")
            agent_id = agent_row["agent_id"]

            cursor.execute("""
                SELECT ta.application_id, ta.task_id, ta.agent_id, ta.status AS app_status
                FROM task_applications ta
                WHERE ta.application_id = %s
                FOR UPDATE
            """, (application_id,))
            app_row = cursor.fetchone()
            if not app_row:
                raise ValueError("Application not found.")
            if int(app_row["agent_id"]) != int(agent_id):
                raise PermissionError("Unauthorized: you can only withdraw your own applications.")
            if app_row["app_status"] in ("Rejected", "Withdrawn"):
                raise ValueError(f"Application is already '{app_row['app_status']}'.")

            task_id = app_row["task_id"]
            cursor.execute("SELECT status, positions_count FROM tasks WHERE task_id = %s FOR UPDATE", (task_id,))
            task_row = cursor.fetchone()
            positions_count = max(1, int((task_row or {}).get("positions_count") or 1))

            cursor.execute("""
                UPDATE task_assignments
                SET assignment_status = 'CANCELLED',
                    cancelled_at = NOW(),
                    cancelled_by = %s,
                    cancellation_reason = 'Application withdrawn by agent'
                WHERE application_id = %s AND assignment_status = 'ASSIGNED'
            """, (user_id, application_id))

            cursor.execute("""
                UPDATE task_applications
                SET status = 'Withdrawn',
                    assigned_at = NULL,
                    assigned_by = NULL,
                    updated_at = NOW()
                WHERE application_id = %s
            """, (application_id,))

            cursor.execute(
                "SELECT COUNT(*) AS cnt FROM task_assignments WHERE task_id = %s AND assignment_status = 'ASSIGNED'",
                (task_id,),
            )
            assigned_count = int((cursor.fetchone() or {}).get("cnt") or 0)
            new_task_status = task_row["status"] if task_row else "ACTIVE"
            if task_row and task_row["status"] == "IN_PROGRESS" and assigned_count < positions_count:
                new_task_status = "ACTIVE"
                cursor.execute("UPDATE tasks SET status = 'ACTIVE', updated_at = NOW() WHERE task_id = %s", (task_id,))

            cursor.execute("""
                INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                VALUES (%s, 'TASK_APPLICATION_WITHDRAWN', 'task_applications', %s, %s, NOW())
            """, (user_id, application_id, json.dumps({
                "application_id": application_id,
                "task_id": task_id,
                "previous_status": app_row["app_status"],
                "new_task_status": new_task_status,
                "assigned_count": assigned_count,
                "positions_count": positions_count,
            })))

        conn.commit()
        return {
            "application_id": application_id,
            "task_id": task_id,
            "status": "Withdrawn",
            "task_status": new_task_status,
            "assigned_count": assigned_count,
            "positions_count": positions_count,
        }
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def get_agent_applications(user_id):
    """
    Retrieve all task applications submitted by an agent with live statuses,
    task details, deliverables, payout, and confirmed assignment metadata.
    """
    conn = get_mysql_connection()
    if not conn:
        return []
    try:
        with conn.cursor() as cursor:
            cursor.execute("SELECT agent_id FROM agents WHERE user_id = %s LIMIT 1", (user_id,))
            agent_row = cursor.fetchone()
            if not agent_row:
                return []
            agent_id = agent_row["agent_id"]

            cursor.execute("""
                SELECT 
                    ta.application_id,
                    ta.task_id,
                    ta.status,
                    ta.applied_at,
                    ta.updated_at,
                    ta.assigned_at,
                    ta.assigned_by,
                    u_assign.full_name AS assigned_by_name,
                    ta.notes,
                    ta.live_check_status,
                    ta.live_check_scheduled_at,
                    ta.live_check_meeting_url,
                    ta.live_check_notes,
                    ta.live_check_completed_at,
                    tas.assignment_id,
                    tas.assignment_status,
                    tas.eligibility_snapshot_json,
                    tas.start_date AS assignment_start_date,
                    tas.end_date AS assignment_end_date,
                    tas.assignment_instructions,
                    tas.completed_at AS assignment_completed_at,
                    t.task_name,
                    t.employer_name,
                    t.description AS task_description,
                    t.status AS task_status,
                    t.positions_count,
                    (SELECT COUNT(*) FROM task_assignments tas2 WHERE tas2.task_id = t.task_id AND tas2.assignment_status = 'ASSIGNED') AS assigned_count,
                    t.work_arrangement,
                    t.location,
                    t.payment_type,
                    t.currency,
                    t.hourly_rate_min,
                    t.hourly_rate_max,
                    t.fixed_budget,
                    t.compensation_amount,
                    t.expected_duration,
                    t.start_date AS task_start_date,
                    c.category_name
                FROM task_applications ta
                JOIN tasks t ON ta.task_id = t.task_id
                JOIN categories c ON t.category_id = c.category_id
                LEFT JOIN users u_assign ON ta.assigned_by = u_assign.user_id
                LEFT JOIN (
                    SELECT t1.*
                    FROM task_assignments t1
                    INNER JOIN (
                        SELECT application_id, MAX(assignment_id) AS max_asg_id
                        FROM task_assignments
                        GROUP BY application_id
                    ) latest_asg ON t1.assignment_id = latest_asg.max_asg_id
                ) tas ON tas.application_id = ta.application_id
                WHERE ta.agent_id = %s
                ORDER BY ta.applied_at DESC
            """, (agent_id,))
            rows = cursor.fetchall()

            results = []
            for r in rows:
                pay_type = r.get("payment_type") or "Fixed Budget"
                curr = r.get("currency") or "KES"
                payout_str = _format_task_payout(
                    pay_type,
                    curr,
                    r.get("hourly_rate_min"),
                    r.get("hourly_rate_max"),
                    r.get("fixed_budget"),
                    r.get("compensation_amount"),
                ) or "Negotiable"
                has_confirmed_asg = bool(r.get("assignment_id") and r.get("assignment_status") in ("ASSIGNED", "COMPLETED") and r.get("status") == "Assigned")
                effective_status = r["status"]
                if effective_status == "Assigned" and not has_confirmed_asg:
                    effective_status = "Shortlisted"

                results.append({
                    "application_id": r["application_id"],
                    "task_id": r["task_id"],
                    "task_name": r["task_name"],
                    "employer_name": r.get("employer_name"),
                    "task_description": r.get("task_description"),
                    "category_name": r["category_name"],
                    "status": effective_status,
                    "task_status": r["task_status"],
                    "positions_count": int(r.get("positions_count") or 1),
                    "assigned_count": int(r.get("assigned_count") or 0),
                    "remaining_positions": max(0, int(r.get("positions_count") or 1) - int(r.get("assigned_count") or 0)),
                    "work_arrangement": r["work_arrangement"],
                    "location": r["location"],
                    "expected_duration": r["expected_duration"],
                    "payment_type": pay_type,
                    "currency": curr,
                    "payout": payout_str,
                    "applied_at": r["applied_at"].isoformat() if hasattr(r["applied_at"], "isoformat") else str(r["applied_at"]),
                    "updated_at": r["updated_at"].isoformat() if hasattr(r["updated_at"], "isoformat") else str(r["updated_at"]),
                    "assigned_at": r["assigned_at"].isoformat() if has_confirmed_asg and r.get("assigned_at") and hasattr(r["assigned_at"], "isoformat") else (r.get("assigned_at") if has_confirmed_asg else None),
                    "assigned_by_name": r.get("assigned_by_name") if has_confirmed_asg else None,
                    "assignment_id": r.get("assignment_id") if has_confirmed_asg else None,
                    "assignment_status": r.get("assignment_status") if has_confirmed_asg else None,
                    "start_date": (
                        r["assignment_start_date"].isoformat()[:10]
                        if r.get("assignment_start_date") and hasattr(r["assignment_start_date"], "isoformat")
                        else (r.get("assignment_start_date") or (r["task_start_date"].isoformat()[:10] if r.get("task_start_date") and hasattr(r["task_start_date"], "isoformat") else r.get("task_start_date")))
                    ),
                    "end_date": r["assignment_end_date"].isoformat()[:10] if r.get("assignment_end_date") and hasattr(r["assignment_end_date"], "isoformat") else r.get("assignment_end_date"),
                    "assignment_instructions": r.get("assignment_instructions") if has_confirmed_asg else None,
                    "completed_at": r["assignment_completed_at"].isoformat() if r.get("assignment_completed_at") and hasattr(r["assignment_completed_at"], "isoformat") else r.get("assignment_completed_at"),
                    "notes": r["notes"],
                    "live_check_status": r.get("live_check_status") or "NOT_REQUESTED",
                    "live_check_scheduled_at": r["live_check_scheduled_at"].isoformat() if r.get("live_check_scheduled_at") and hasattr(r["live_check_scheduled_at"], "isoformat") else r.get("live_check_scheduled_at"),
                    "live_check_meeting_url": r.get("live_check_meeting_url"),
                    "live_check_notes": r.get("live_check_notes"),
                    "live_check_completed_at": r["live_check_completed_at"].isoformat() if r.get("live_check_completed_at") and hasattr(r["live_check_completed_at"], "isoformat") else r.get("live_check_completed_at"),
                })
            return results
    except Exception as e:
        logger.error(f"Error fetching agent applications for user {user_id}: {e}")
        return []
    finally:
        conn.close()


def _format_assignment_record(row):
    """Hydrate a joined `task_assignments` row into an Agent-facing payload (zero ML fields)."""
    base = serialize_sql_row(row)
    orig_snap = _parse_json_field(base.pop("original_task_snapshot_json", None), {})
    elig_snap = _parse_json_field(base.pop("eligibility_snapshot_json", None), {})
    asg_terms = _parse_json_field(base.pop("assignment_terms_json", None), {})

    spec_fields = _hydrate_task_specification({
        "employer_name": base.get("employer_name"),
        "role_purpose": base.get("role_purpose"),
        "intended_outcome": base.get("intended_outcome"),
        "target_stakeholders": base.get("target_stakeholders"),
        "responsibilities_json": base.pop("responsibilities_json", None),
        "deliverables_json": base.pop("deliverables_json", None),
        "skills_specification_json": base.pop("skills_specification_json", None),
        "tools_resources_json": base.pop("tools_resources_json", None),
        "working_hours": base.get("working_hours"),
        "start_date": base.get("task_start_date"),
        "work_conditions": base.get("work_conditions"),
        "compensation_amount": base.get("compensation_amount"),
        "payment_terms": base.get("payment_terms"),
        "payment_frequency": base.get("payment_frequency"),
    })

    pay_type = base.get("payment_type") or orig_snap.get("payment_type") or "Fixed Budget"
    curr = base.get("currency") or orig_snap.get("currency") or "KES"
    payout_str = _format_task_payout(
        pay_type,
        curr,
        base.get("hourly_rate_min"),
        base.get("hourly_rate_max"),
        base.get("fixed_budget"),
        spec_fields.get("compensation_amount"),
    ) or orig_snap.get("payout")

    asg_start = base.get("start_date") or spec_fields.get("start_date") or orig_snap.get("start_date")
    asg_end = base.get("end_date")

    return {
        "assignment_id": base["assignment_id"],
        "assignment_reference": f"VM-ASG-{int(base['assignment_id']):04d}",
        "application_id": base["application_id"],
        "task_id": base["task_id"],
        "agent_id": base["agent_id"],
        "assignment_status": base["assignment_status"],
        "assigned_at": base.get("assigned_at"),
        "assigned_by": base.get("assigned_by"),
        "assigned_by_name": base.get("assigned_by_name") or base.get("contact_name"),
        "start_date": asg_start,
        "end_date": asg_end,
        "assignment_instructions": base.get("assignment_instructions"),
        "assignment_terms": asg_terms if isinstance(asg_terms, dict) else {},
        "contact": {
            "name": base.get("contact_name") or base.get("assigned_by_name"),
            "email": base.get("contact_email") or base.get("assigned_by_email"),
            "phone": base.get("contact_phone"),
        },
        "completed_at": base.get("completed_at"),
        "completion_notes": base.get("completion_notes"),
        "performance_rating": float(base["performance_rating"]) if base.get("performance_rating") is not None else None,
        "cancelled_at": base.get("cancelled_at"),
        "cancellation_reason": base.get("cancellation_reason"),
        "task_name": base.get("task_name") or orig_snap.get("task_name"),
        "title": base.get("task_name") or orig_snap.get("title"),
        "employer_name": spec_fields.get("employer_name") or orig_snap.get("employer_name"),
        "category": base.get("category_name") or orig_snap.get("category_name"),
        "category_name": base.get("category_name") or orig_snap.get("category_name"),
        "task_status": base.get("task_status"),
        "description": base.get("task_description") or orig_snap.get("description"),
        "role_purpose": spec_fields.get("role_purpose") or orig_snap.get("role_purpose"),
        "intended_outcome": spec_fields.get("intended_outcome") or orig_snap.get("intended_outcome"),
        "target_stakeholders": spec_fields.get("target_stakeholders") or orig_snap.get("target_stakeholders"),
        "responsibilities": spec_fields.get("responsibilities") or orig_snap.get("responsibilities", []),
        "deliverables": base.get("deliverables") or orig_snap.get("deliverables"),
        "deliverables_structured": spec_fields.get("deliverables_structured") or orig_snap.get("deliverables_structured", []),
        "required_skills": base.get("required_skills") or orig_snap.get("required_skills"),
        "skills_specification": spec_fields.get("skills_specification") or orig_snap.get("skills_specification", {"mandatory": [], "preferred": []}),
        "tools_and_resources": spec_fields.get("tools_and_resources") or orig_snap.get("tools_and_resources", []),
        "work_arrangement": base.get("work_arrangement") or orig_snap.get("work_arrangement") or "Remote",
        "location": base.get("location") or orig_snap.get("location"),
        "working_hours": spec_fields.get("working_hours") or orig_snap.get("working_hours"),
        "expected_duration": base.get("expected_duration") or orig_snap.get("expected_duration"),
        "work_conditions": spec_fields.get("work_conditions") or orig_snap.get("work_conditions"),
        "payment_type": pay_type,
        "currency": curr,
        "hourly_rate_min": float(base["hourly_rate_min"]) if base.get("hourly_rate_min") is not None else orig_snap.get("hourly_rate_min"),
        "hourly_rate_max": float(base["hourly_rate_max"]) if base.get("hourly_rate_max") is not None else orig_snap.get("hourly_rate_max"),
        "fixed_budget": float(base["fixed_budget"]) if base.get("fixed_budget") is not None else orig_snap.get("fixed_budget"),
        "compensation_amount": spec_fields.get("compensation_amount") if spec_fields.get("compensation_amount") is not None else orig_snap.get("compensation_amount"),
        "payout": payout_str,
        "payment_terms": spec_fields.get("payment_terms") or orig_snap.get("payment_terms"),
        "payment_frequency": spec_fields.get("payment_frequency") or orig_snap.get("payment_frequency"),
        "original_task_specification": orig_snap if isinstance(orig_snap, dict) else {},
        "eligibility_snapshot": elig_snap if isinstance(elig_snap, dict) else {},
    }


def get_agent_assignments(user_id, status_filter=None):
    """
    Retrieve confirmed task assignments strictly belonging to the authenticated agent.
    Omits ML suitability predictions and model confidence scores.
    """
    conn = get_mysql_connection()
    if not conn:
        return []
    try:
        with conn.cursor() as cursor:
            cursor.execute("SELECT agent_id FROM agents WHERE user_id = %s LIMIT 1", (user_id,))
            agent_row = cursor.fetchone()
            if not agent_row:
                return []
            agent_id = agent_row["agent_id"]

            where_extra = ""
            params = [agent_id]
            if status_filter and status_filter.upper() in ("ASSIGNED", "COMPLETED", "CANCELLED"):
                where_extra = " AND tas.assignment_status = %s"
                params.append(status_filter.upper())

            cursor.execute(
                f"""
                SELECT
                    tas.assignment_id, tas.application_id, tas.task_id, tas.agent_id,
                    tas.assigned_by, tas.assignment_status, tas.assigned_at,
                    tas.start_date, tas.end_date, tas.assignment_instructions,
                    tas.contact_name, tas.contact_email, tas.contact_phone,
                    tas.assignment_terms_json, tas.original_task_snapshot_json,
                    tas.eligibility_snapshot_json, tas.completed_at, tas.completion_notes,
                    tas.performance_rating,
                    tas.cancelled_at, tas.cancellation_reason,
                    u_by.full_name AS assigned_by_name, u_by.email AS assigned_by_email,
                    t.task_name, t.employer_name, t.description AS task_description,
                    t.role_purpose, t.intended_outcome, t.target_stakeholders,
                    t.responsibilities_json, t.status AS task_status,
                    t.work_arrangement, t.location, t.working_hours,
                    t.deliverables, t.deliverables_json, t.required_skills,
                    t.skills_specification_json, t.tools_resources_json,
                    t.payment_type, t.currency, t.hourly_rate_min, t.hourly_rate_max,
                    t.fixed_budget, t.compensation_amount, t.payment_terms, t.payment_frequency,
                    t.expected_duration, t.start_date AS task_start_date, t.work_conditions,
                    c.category_name
                FROM task_assignments tas
                JOIN tasks t ON tas.task_id = t.task_id
                JOIN categories c ON t.category_id = c.category_id
                LEFT JOIN users u_by ON tas.assigned_by = u_by.user_id
                WHERE tas.agent_id = %s {where_extra}
                ORDER BY
                    CASE tas.assignment_status WHEN 'ASSIGNED' THEN 0 WHEN 'COMPLETED' THEN 1 ELSE 2 END,
                    tas.assigned_at DESC,
                    tas.assignment_id DESC
                """,
                tuple(params),
            )
            return [_format_assignment_record(r) for r in cursor.fetchall()]
    except Exception as e:
        logger.error(f"Error loading assignments for user {user_id}: {e}")
        return []
    finally:
        conn.close()


def get_agent_assignment_detail(user_id, assignment_id):
    """
    Retrieve a single assignment record verified against the authenticated agent's ownership.
    Raises PermissionError if the assignment belongs to another agent. Returns None if not found.
    """
    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable.")
    try:
        with conn.cursor() as cursor:
            cursor.execute("SELECT agent_id FROM agents WHERE user_id = %s LIMIT 1", (user_id,))
            agent_row = cursor.fetchone()
            if not agent_row:
                raise PermissionError("Agent profile not found.")
            agent_id = int(agent_row["agent_id"])

            cursor.execute(
                """
                SELECT
                    tas.assignment_id, tas.application_id, tas.task_id, tas.agent_id,
                    tas.assigned_by, tas.assignment_status, tas.assigned_at,
                    tas.start_date, tas.end_date, tas.assignment_instructions,
                    tas.contact_name, tas.contact_email, tas.contact_phone,
                    tas.assignment_terms_json, tas.original_task_snapshot_json,
                    tas.eligibility_snapshot_json, tas.completed_at, tas.completion_notes,
                    tas.performance_rating,
                    tas.cancelled_at, tas.cancellation_reason,
                    u_by.full_name AS assigned_by_name, u_by.email AS assigned_by_email,
                    t.task_name, t.employer_name, t.description AS task_description,
                    t.role_purpose, t.intended_outcome, t.target_stakeholders,
                    t.responsibilities_json, t.status AS task_status,
                    t.work_arrangement, t.location, t.working_hours,
                    t.deliverables, t.deliverables_json, t.required_skills,
                    t.skills_specification_json, t.tools_resources_json,
                    t.payment_type, t.currency, t.hourly_rate_min, t.hourly_rate_max,
                    t.fixed_budget, t.compensation_amount, t.payment_terms, t.payment_frequency,
                    t.expected_duration, t.start_date AS task_start_date, t.work_conditions,
                    c.category_name
                FROM task_assignments tas
                JOIN tasks t ON tas.task_id = t.task_id
                JOIN categories c ON t.category_id = c.category_id
                LEFT JOIN users u_by ON tas.assigned_by = u_by.user_id
                WHERE tas.assignment_id = %s
                LIMIT 1
                """,
                (assignment_id,),
            )
            row = cursor.fetchone()
            if not row:
                return None
            if int(row["agent_id"]) != agent_id:
                raise PermissionError("Unauthorized: you can only view your own assignments.")
            return _format_assignment_record(row)
    finally:
        conn.close()


def get_user_notifications(user_id, limit=25, unread_only=False):
    """Fetch persistent in-app notifications and unread count for a user."""
    try:
        safe_limit = max(1, min(100, int(limit or 25)))
    except (TypeError, ValueError):
        safe_limit = 25

    conn = get_mysql_connection()
    if not conn:
        return {"notifications": [], "unread_count": 0}
    try:
        with conn.cursor() as cursor:
            where_clause = "user_id = %s"
            params = [int(user_id)]
            if unread_only:
                where_clause += " AND is_read = 0"

            cursor.execute(
                f"""
                SELECT notification_id, user_id, notification_type, title, message,
                       action_url, related_task_id, related_application_id,
                       related_assignment_id, is_read, read_at, created_at
                FROM notifications
                WHERE {where_clause}
                ORDER BY created_at DESC, notification_id DESC
                LIMIT %s
                """,
                tuple(params + [safe_limit]),
            )
            items = []
            for row in cursor.fetchall():
                item = serialize_sql_row(row)
                item["is_read"] = bool(item.get("is_read"))
                items.append(item)

            cursor.execute(
                "SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = %s AND is_read = 0",
                (int(user_id),),
            )
            unread_count = int((cursor.fetchone() or {}).get("cnt") or 0)
            return {"notifications": items, "unread_count": unread_count}
    except Exception as e:
        logger.error(f"Error fetching notifications for user {user_id}: {e}")
        return {"notifications": [], "unread_count": 0}
    finally:
        conn.close()


def mark_notification_read(user_id, notification_id):
    """Mark a single notification owned by `user_id` as read and return remaining unread count."""
    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable.")
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT notification_id, is_read
                FROM notifications
                WHERE notification_id = %s AND user_id = %s
                FOR UPDATE
                """,
                (int(notification_id), int(user_id)),
            )
            row = cursor.fetchone()
            if not row:
                raise ValueError("Notification not found.")

            if not row["is_read"]:
                cursor.execute(
                    """
                    UPDATE notifications
                    SET is_read = 1,
                        read_at = COALESCE(read_at, NOW())
                    WHERE notification_id = %s AND user_id = %s
                    """,
                    (int(notification_id), int(user_id)),
                )

            cursor.execute(
                "SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = %s AND is_read = 0",
                (int(user_id),),
            )
            remaining = int((cursor.fetchone() or {}).get("cnt") or 0)
        conn.commit()
        return {
            "notification_id": int(notification_id),
            "is_read": True,
            "unread_count": remaining,
        }
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def mark_all_notifications_read(user_id):
    """Mark all unread notifications for `user_id` as read."""
    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable.")
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                UPDATE notifications
                SET is_read = 1,
                    read_at = COALESCE(read_at, NOW())
                WHERE user_id = %s AND is_read = 0
                """,
                (int(user_id),),
            )
            marked_count = int(cursor.rowcount or 0)
        conn.commit()
        return {"marked_count": marked_count, "unread_count": 0}
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def get_admin_assessments():
    """Retrieve all historical competency assessments across all agents."""
    conn = get_mysql_connection()
    if not conn:
        return []

    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                SELECT 
                    er.exam_result_id,
                    er.exam_id,
                    ex.exam_name,
                    ex.passing_score,
                    c.category_name,
                    er.agent_id,
                    u.full_name AS agent_name,
                    u.email AS agent_email,
                    er.assessment_score,
                    er.passed,
                    er.attempt_number,
                    er.completed_at,
                    mp.prediction_id,
                    mp.predicted_competency,
                    mp.confidence,
                    mp.predicted_at,
                    al.description AS audit_payload
                FROM exam_results er
                JOIN agents a ON er.agent_id = a.agent_id
                JOIN users u ON a.user_id = u.user_id
                LEFT JOIN exams ex ON er.exam_id = ex.exam_id
                LEFT JOIN categories c ON ex.category_id = c.category_id
                LEFT JOIN ml_predictions mp ON er.exam_result_id = mp.exam_result_id
                LEFT JOIN audit_logs al ON (al.entity_type = 'ml_predictions' AND al.entity_id = mp.prediction_id AND al.action = 'ASSESSMENT_COMPLETED')
                ORDER BY er.completed_at DESC, er.exam_result_id DESC
            """)
            rows = cursor.fetchall()
            assessments = []
            for r in rows:
                item = serialize_sql_row(r)
                if item.get("confidence") is not None:
                    c = float(item["confidence"])
                    item["confidence_percent"] = round(c * 100.0 if c <= 1.0 else c, 1)
                else:
                    item["confidence_percent"] = None

                raw_payload = item.pop("audit_payload", None)
                features = {}
                if raw_payload:
                    try:
                        parsed = json.loads(raw_payload) if isinstance(raw_payload, str) else raw_payload
                        features = parsed.get("assessment_data", {})
                    except Exception:
                        features = {}
                item["features"] = features
                assessments.append(item)
            return assessments
    except Exception as e:
        logger.error(f"Error fetching admin assessments: {e}")
        return []
    finally:
        conn.close()


def get_admin_reviews():
    """Retrieve eligibility evaluations from v_eligibility_summary view."""
    conn = get_mysql_connection()
    if not conn:
        return []

    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                SELECT 
                    evaluation_id,
                    agent_id,
                    agent_name,
                    agent_email,
                    task_id,
                    task_name,
                    prediction_id,
                    predicted_competency,
                    prediction_confidence,
                    eligibility_status,
                    review_status,
                    explanation,
                    evaluated_at,
                    reviewed_at
                FROM v_eligibility_summary
                ORDER BY evaluated_at DESC
            """)
            reviews = []
            for r in cursor.fetchall():
                row = serialize_sql_row(r)
                if row.get("prediction_confidence") is not None:
                    c = float(row["prediction_confidence"])
                    row["confidence_percent"] = round(c * 100.0 if c <= 1.0 else c, 1)
                else:
                    row["confidence_percent"] = None
                reviews.append(row)
            return reviews
    except Exception as e:
        logger.error(f"Error fetching admin reviews: {e}")
        return []
    finally:
        conn.close()


def get_admin_review_detail(evaluation_id):
    """Retrieve detailed breakdown of an eligibility evaluation including check criteria."""
    conn = get_mysql_connection()
    if not conn:
        return None

    try:
        with conn.cursor() as cursor:
            # 1. Summary details
            cursor.execute("""
                SELECT 
                    ee.evaluation_id,
                    ee.agent_id,
                    u.full_name AS agent_name,
                    u.email AS agent_email,
                    ee.task_id,
                    t.task_name,
                    ee.prediction_id,
                    mp.predicted_competency,
                    mp.confidence AS prediction_confidence,
                    ee.eligibility_status,
                    ee.review_status,
                    ee.explanation,
                    ee.reviewer_id,
                    rev_u.full_name AS reviewer_name,
                    ee.review_comments,
                    ee.evaluated_at,
                    ee.reviewed_at
                FROM eligibility_evaluations ee
                JOIN agents a ON ee.agent_id = a.agent_id
                JOIN users u ON a.user_id = u.user_id
                JOIN tasks t ON ee.task_id = t.task_id
                LEFT JOIN ml_predictions mp ON ee.prediction_id = mp.prediction_id
                LEFT JOIN users rev_u ON ee.reviewer_id = rev_u.user_id
                WHERE ee.evaluation_id = %s
                LIMIT 1
            """, (evaluation_id,))
            detail_row = cursor.fetchone()
            if not detail_row:
                return None

            detail = serialize_sql_row(detail_row)
            if detail.get("prediction_confidence") is not None:
                c = float(detail["prediction_confidence"])
                detail["confidence_percent"] = round(c * 100.0 if c <= 1.0 else c, 1)

            # 2. Individual requirement checks
            cursor.execute("""
                SELECT 
                    check_id,
                    evaluation_id,
                    requirement_type,
                    expected_value,
                    actual_value,
                    passed,
                    failure_reason
                FROM eligibility_checks
                WHERE evaluation_id = %s
                ORDER BY check_id ASC
            """, (evaluation_id,))
            checks = [serialize_sql_row(c) for c in cursor.fetchall()]
            detail["checks"] = checks
            return detail
    except Exception as e:
        logger.error(f"Error fetching review detail {evaluation_id}: {e}")
        return None
    finally:
        conn.close()


def update_admin_review_decision(evaluation_id, decision, reviewer_id, comments=""):
    """Update review_status ('APPROVED'|'REJECTED') and eligibility_status for an evaluation."""
    conn = get_mysql_connection()
    if not conn:
        return False, "Database connection unavailable."

    valid_decisions = {"APPROVED", "REJECTED"}
    if decision not in valid_decisions:
        return False, f"Invalid decision '{decision}'. Expected APPROVED or REJECTED."

    new_eligibility = "ELIGIBLE" if decision == "APPROVED" else "NOT_ELIGIBLE"

    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                UPDATE eligibility_evaluations
                SET 
                    review_status = %s,
                    eligibility_status = %s,
                    reviewer_id = %s,
                    review_comments = %s,
                    reviewed_at = CURRENT_TIMESTAMP
                WHERE evaluation_id = %s
            """, (decision, new_eligibility, reviewer_id, comments, evaluation_id))
            conn.commit()

            # Record audit log
            try:
                log_audit_event(
                    user_id=reviewer_id,
                    action=f"ELIGIBILITY_REVIEW_{decision}",
                    entity_type="eligibility_evaluations",
                    entity_id=evaluation_id,
                    details={
                        "decision": decision,
                        "new_eligibility": new_eligibility,
                        "comments": comments
                    }
                )
            except Exception as log_err:
                logger.warning(f"Failed to log audit event: {log_err}")

            return True, f"Review decision '{decision}' recorded successfully."
    except Exception as e:
        logger.error(f"Error updating review decision: {e}")
        return False, str(e)
    finally:
        conn.close()


# =====================================================================
# AGENT PROFILE, EXPERIENCE, AND CERTIFICATION WORKFLOWS
# =====================================================================

def calculate_agent_verified_experience(agent_id, cursor=None):
    """
    Safely calculate verified experience months for an agent from approved records.
    Merges overlapping date intervals within categories to prevent double-counting.
    """
    def _calc_with_cursor(cur):
        cur.execute("""
            SELECT job_title, company, work_category, start_date, end_date, is_current
            FROM agent_experience
            WHERE agent_id = %s AND verification_status = 'VERIFIED'
            ORDER BY start_date ASC
        """, (agent_id,))
        rows = cur.fetchall()

        today = datetime.now().date()

        def _merge_intervals(intervals):
            if not intervals:
                return []
            sorted_ints = sorted(intervals, key=lambda x: (x[0], x[1]))
            merged = []
            for start, end in sorted_ints:
                if not merged:
                    merged.append([start, end])
                else:
                    prev_start, prev_end = merged[-1]
                    if start <= prev_end:
                        merged[-1][1] = max(prev_end, end)
                    else:
                        merged.append([start, end])
            return merged

        def _duration_months(merged):
            total = 0
            for start, end in merged:
                months = (end.year - start.year) * 12 + (end.month - start.month)
                total += max(1, months)
            return total

        sales_intervals = []
        cs_intervals = []
        all_intervals = []

        for r in rows:
            start = r["start_date"]
            if isinstance(start, str):
                start = datetime.strptime(start, "%Y-%m-%d").date()

            end = r["end_date"]
            if r["is_current"] or not end:
                end = today
            elif isinstance(end, str):
                end = datetime.strptime(end, "%Y-%m-%d").date()

            if start > end:
                continue

            interval = (start, end)
            all_intervals.append(interval)

            cat = r["work_category"]
            if cat == "Sales":
                sales_intervals.append(interval)
            elif cat == "Customer Service":
                cs_intervals.append(interval)

        merged_sales = _merge_intervals(sales_intervals)
        merged_cs = _merge_intervals(cs_intervals)
        merged_all = _merge_intervals(all_intervals)

        sales_months = _duration_months(merged_sales)
        cs_months = _duration_months(merged_cs)
        total_months = _duration_months(merged_all)

        # Update agents.experience_months
        cur.execute("""
            UPDATE agents 
            SET experience_months = %s, updated_at = NOW() 
            WHERE agent_id = %s
        """, (total_months, agent_id))

        other_months = max(0, total_months - (sales_months + cs_months))

        return {
            "previous_experience_months": total_months,
            "total_experience_months": total_months,
            "sales_experience_months": sales_months,
            "customer_service_experience_months": cs_months,
            "other_experience_months": other_months,
            "verified_entries_count": len(rows)
        }

    if cursor:
        return _calc_with_cursor(cursor)

    conn = get_mysql_connection()
    if not conn:
        return {
            "previous_experience_months": 0,
            "total_experience_months": 0,
            "sales_experience_months": 0,
            "customer_service_experience_months": 0,
            "other_experience_months": 0,
            "verified_entries_count": 0
        }
    try:
        with conn.cursor() as cur:
            res = _calc_with_cursor(cur)
            conn.commit()
            return res
    except Exception as e:
        conn.rollback()
        logger.error(f"Error calculating verified experience for agent {agent_id}: {e}")
        return {
            "previous_experience_months": 0,
            "sales_experience_months": 0,
            "customer_service_experience_months": 0,
            "verified_entries_count": 0
        }
    finally:
        conn.close()


def calculate_agent_verified_certifications(agent_id, cursor=None):
    """
    Safely derive certification metrics from authoritative verified credentials.
    """
    def _calc_with_cursor(cur):
        cur.execute("""
            SELECT ac.agent_certification_id, ac.certification_id, ac.status, ac.expiry_date,
                   c.category_id, c.certification_name
            FROM agent_certifications ac
            LEFT JOIN certifications c ON ac.certification_id = c.certification_id
            WHERE ac.agent_id = %s 
              AND ac.status IN ('ACTIVE', 'VERIFIED')
              AND (ac.expiry_date IS NULL OR ac.expiry_date >= CURDATE())
        """, (agent_id,))
        rows = cur.fetchall()
        cert_count = len(rows)
        relevant_cert = 1.0 if cert_count > 0 else 0.0
        certified_leverage = cert_count * (1.0 + relevant_cert)
        return {
            "certification_count": float(cert_count),
            "relevant_certification": relevant_cert,
            "certified_leverage": certified_leverage,
            "active_cert_ids": [r["certification_id"] for r in rows if r["certification_id"]]
        }

    if cursor:
        return _calc_with_cursor(cursor)

    conn = get_mysql_connection()
    if not conn:
        return {"certification_count": 0.0, "relevant_certification": 0.0, "certified_leverage": 0.0, "active_cert_ids": []}
    try:
        with conn.cursor() as cur:
            return _calc_with_cursor(cur)
    finally:
        conn.close()


def get_agent_profile_data(user_id):
    """
    Retrieve comprehensive agent profile data including verified work experience,
    certifications, assessment summary, and reliable readiness percentage.
    """
    conn = get_mysql_connection()
    if not conn:
        return None
    try:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT 
                    u.user_id,
                    u.full_name,
                    u.email,
                    u.role,
                    u.is_active,
                    u.email_verified,
                    u.created_at AS member_since,
                    a.agent_id,
                    a.phone,
                    a.education,
                    a.bio,
                    a.location,
                    a.availability_status,
                    a.status AS agent_status,
                    a.experience_months
                FROM users u
                JOIN agents a ON u.user_id = a.user_id
                WHERE u.user_id = %s
                LIMIT 1
            """, (user_id,))
            user_row = cur.fetchone()
            if not user_row:
                return None

            profile = serialize_sql_row(user_row)
            agent_id = profile["agent_id"]

            exp_metrics = calculate_agent_verified_experience(agent_id, cur)
            profile["verified_experience"] = exp_metrics

            cert_metrics = calculate_agent_verified_certifications(agent_id, cur)
            profile["verified_certifications"] = cert_metrics

            assessment_rec = get_agent_assessment(user_id)
            profile["assessment_summary"] = {
                "has_assessed": bool(assessment_rec and assessment_rec.get("has_assessed")),
                "competency_level": assessment_rec.get("competency_level", "Not Yet Assessed") if assessment_rec else "Not Yet Assessed",
                "evaluation_decision": assessment_rec.get("evaluation_decision", "Not Yet Evaluated") if assessment_rec else "Not Yet Evaluated",
                "confidence": assessment_rec.get("confidence") if assessment_rec else None,
                "attempt_number": assessment_rec.get("attempt_number", 0) if assessment_rec else 0,
                "completed_at": assessment_rec.get("completed_at") if assessment_rec else None,
                "overall_score": assessment_rec.get("assessment", {}).get("assessment_score") if assessment_rec and assessment_rec.get("assessment") else None,
                "scores": {
                    "communication": assessment_rec.get("assessment", {}).get("communication_score") if assessment_rec and assessment_rec.get("assessment") else None,
                    "product_knowledge": assessment_rec.get("assessment", {}).get("product_knowledge_score") if assessment_rec and assessment_rec.get("assessment") else None,
                    "sales_skill": assessment_rec.get("assessment", {}).get("sales_skill_score") if assessment_rec and assessment_rec.get("assessment") else None,
                    "customer_service": assessment_rec.get("assessment", {}).get("customer_service_score") if assessment_rec and assessment_rec.get("assessment") else None,
                }
            }

            # Profile readiness is based on 3 profile pillars. Assessments are
            # task-specific and are evaluated per task, not as a profile pillar.
            readiness_checks = {
                "personal_info": bool(profile.get("phone") and profile.get("location") and profile.get("bio")),
                "experience": exp_metrics["verified_entries_count"] > 0,
                "certification": cert_metrics["certification_count"] > 0
            }
            completed_pillars = sum(1 for passed in readiness_checks.values() if passed)
            readiness = round(completed_pillars * 100 / len(readiness_checks))

            profile["readiness_score"] = readiness
            profile["readiness_checks"] = readiness_checks

            try:
                from backend.skills_and_docs import get_agent_skills_and_categories
                sc_data = get_agent_skills_and_categories(agent_id=agent_id)
                profile["declared_skills"] = sc_data.get("skills", [])
                profile["specialisations"] = sc_data.get("categories", [])
            except Exception as sc_err:
                logger.warning(f"Could not attach skills/categories to profile {agent_id}: {sc_err}")
                profile["declared_skills"] = []
                profile["specialisations"] = []

            conn.commit()
            return profile
    except Exception as e:
        logger.error(f"Error loading agent profile for user {user_id}: {e}")
        return None
    finally:
        conn.close()


def get_admin_agent_dossier(agent_id):
    """
    Build the complete Workforce Officer inspection dossier for an agent:
    profile info, experiences (without supervisor verification tokens), certifications,
    per-topic assessment results, active assignments, and rated completed past tasks.
    """
    conn = get_mysql_connection()
    if not conn:
        return None

    agent_user_id = None
    topic_assessments = []
    active_assignments = []
    past_summary = {
        "past_tasks_count": 0,
        "rated_tasks_count": 0,
        "average_rating": None,
        "active_assignments_count": 0,
        "past_tasks": [],
    }
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT user_id FROM agents WHERE agent_id = %s LIMIT 1", (agent_id,))
            ag_row = cur.fetchone()
            if not ag_row:
                return None
            agent_user_id = ag_row["user_id"]

            # Latest topic result per active assessment topic
            cur.execute(
                """
                SELECT
                    top.topic_id,
                    top.topic_name,
                    top.passing_score,
                    atr.result_id,
                    atr.score,
                    atr.passed,
                    atr.completed_at
                FROM agent_topic_results atr
                INNER JOIN (
                    SELECT topic_id, MAX(result_id) AS max_result_id
                    FROM agent_topic_results
                    WHERE agent_id = %s
                    GROUP BY topic_id
                ) latest_atr ON atr.result_id = latest_atr.max_result_id
                JOIN assessment_topics top ON atr.topic_id = top.topic_id
                WHERE top.status = 'ACTIVE'
                ORDER BY top.topic_id ASC
                """,
                (agent_id,),
            )
            for row in cur.fetchall():
                item = serialize_sql_row(row)
                item["passed"] = bool(item.get("passed"))
                item["score"] = float(item["score"]) if item.get("score") is not None else None
                item["passing_score"] = (
                    float(item["passing_score"]) if item.get("passing_score") is not None else 70.0
                )
                topic_assessments.append(item)

            past_summary = _get_agents_past_tasks_summary(cur, [agent_id]).get(
                int(agent_id), past_summary
            )

            # Active current assignments
            cur.execute(
                """
                SELECT
                    tas.assignment_id,
                    tas.task_id,
                    t.task_name,
                    c.category_name,
                    tas.assigned_at,
                    tas.start_date,
                    tas.end_date
                FROM task_assignments tas
                JOIN tasks t ON tas.task_id = t.task_id
                LEFT JOIN categories c ON t.category_id = c.category_id
                WHERE tas.agent_id = %s
                  AND tas.assignment_status = 'ASSIGNED'
                ORDER BY tas.assigned_at DESC, tas.assignment_id DESC
                """,
                (agent_id,),
            )
            for row in cur.fetchall():
                asg_item = serialize_sql_row(row)
                asg_item["assignment_reference"] = f"VM-ASG-{int(asg_item['assignment_id']):04d}"
                active_assignments.append(asg_item)
    except Exception as e:
        logger.error(f"Error building admin dossier query parts for agent {agent_id}: {e}")
        return None
    finally:
        conn.close()

    profile = get_agent_profile_data(agent_user_id)
    if not profile:
        return None

    experiences = []
    for exp in get_agent_experiences(agent_user_id):
        cleaned = dict(exp)
        cleaned.pop("verification_token", None)
        cleaned.pop("token_expires_at", None)
        experiences.append(cleaned)

    certifications = get_agent_certifications_list(agent_user_id)

    verified_exp = profile.get("verified_experience") or {}
    verified_exp["total_verified_months"] = verified_exp.get(
        "total_months", profile.get("experience_months", 0)
    )
    profile["verified_experience"] = verified_exp
    profile["experiences"] = experiences
    profile["certifications"] = certifications
    profile["topic_assessments"] = topic_assessments
    profile["active_assignments"] = active_assignments
    profile["past_tasks_count"] = past_summary["past_tasks_count"]
    profile["rated_tasks_count"] = past_summary["rated_tasks_count"]
    profile["average_rating"] = past_summary["average_rating"]
    profile["active_assignments_count"] = past_summary["active_assignments_count"]
    profile["past_tasks"] = past_summary["past_tasks"]
    return profile


def update_agent_profile(user_id, data):
    """
    Update editable personal information for an agent.
    Strictly prevents modification of system role, agent_id, verification statuses, or experience counts.
    """
    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable")
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT agent_id FROM agents WHERE user_id = %s", (user_id,))
            ag = cur.fetchone()
            if not ag:
                raise ValueError("Agent profile not found")
            agent_id = ag["agent_id"]

            full_name = data.get("full_name")
            if full_name is not None:
                full_name = str(full_name).strip()
                if len(full_name) < 2:
                    raise ValueError("Full legal name must be at least 2 characters")
                cur.execute("UPDATE users SET full_name = %s, updated_at = NOW() WHERE user_id = %s", (full_name, user_id))

            phone = data.get("phone")
            location = data.get("location")
            bio = data.get("bio")
            education = data.get("education")

            cur.execute("""
                UPDATE agents 
                SET phone = %s, location = %s, bio = %s, education = %s, updated_at = NOW()
                WHERE agent_id = %s
            """, (
                str(phone).strip() if phone else None,
                str(location).strip() if location else None,
                str(bio).strip() if bio else None,
                str(education).strip() if education else None,
                agent_id
            ))

            cur.execute("""
                INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                VALUES (%s, 'AGENT_PROFILE_UPDATED', 'agents', %s, 'Personal profile details updated', NOW())
            """, (user_id, agent_id))

            conn.commit()
            return True
    except Exception as e:
        conn.rollback()
        logger.error(f"Error updating agent profile for user {user_id}: {e}")
        raise
    finally:
        conn.close()


def get_agent_experiences(user_id):
    conn = get_mysql_connection()
    if not conn:
        return []
    try:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT ae.experience_id, ae.agent_id, ae.job_title, ae.company, ae.work_category,
                       ae.description, ae.start_date, ae.end_date, ae.is_current,
                       ae.supervisor_name, ae.supervisor_email, ae.supervisor_phone,
                       ae.verification_status, ae.rejection_reason, ae.reviewed_at, ae.created_at,
                       ae.verification_token, ae.token_expires_at, ae.verified_via, ae.supervisor_feedback,
                       rev.full_name AS reviewer_name
                FROM agent_experience ae
                JOIN agents a ON ae.agent_id = a.agent_id
                LEFT JOIN users rev ON ae.reviewed_by = rev.user_id
                WHERE a.user_id = %s
                ORDER BY ae.is_current DESC, ae.end_date DESC, ae.start_date DESC
            """, (user_id,))
            rows = []
            for r in cur.fetchall():
                row = serialize_sql_row(r)
                row["status"] = row.get("verification_status")
                rows.append(row)
            return rows
    finally:
        conn.close()


def create_agent_experience(user_id, exp_data):
    job_title = str(exp_data.get("job_title", "")).strip()
    company = str(exp_data.get("company", "")).strip()
    work_category = exp_data.get("work_category", "Other")
    start_date = exp_data.get("start_date")
    end_date = exp_data.get("end_date")
    is_current = bool(exp_data.get("is_current", False))
    description = exp_data.get("description", "").strip()

    # Supervisor / Manager reference inputs
    supervisor_name = str(exp_data.get("supervisor_name", "")).strip() or None
    supervisor_email = str(exp_data.get("supervisor_email", "")).strip() or None
    supervisor_phone = str(exp_data.get("supervisor_phone", "")).strip() or None

    if len(job_title) < 2:
        raise ValueError("Job title is required (minimum 2 characters)")
    if len(company) < 2:
        raise ValueError("Company or organization name is required (minimum 2 characters)")
    if work_category not in ("Sales", "Customer Service", "Other"):
        raise ValueError("Work category must be 'Sales', 'Customer Service', or 'Other'")
    if not start_date:
        raise ValueError("Start date is required")

    try:
        s_date = datetime.strptime(str(start_date), "%Y-%m-%d").date()
    except ValueError:
        raise ValueError("Start date must be in YYYY-MM-DD format")

    if not is_current and end_date:
        try:
            e_date = datetime.strptime(str(end_date), "%Y-%m-%d").date()
        except ValueError:
            raise ValueError("End date must be in YYYY-MM-DD format")
        if s_date > e_date:
            raise ValueError("End date must be on or after start date")
    elif is_current:
        end_date = None
        e_date = None

    # Enforce mandatory former supervisor/manager reference
    if not supervisor_name or len(supervisor_name) < 2:
        raise ValueError("Supervisor / Manager name is mandatory for employment verification (minimum 2 characters)")
    if not supervisor_email or "@" not in supervisor_email or "." not in supervisor_email:
        raise ValueError("Supervisor corporate email is mandatory and must be a valid email address")

    # Generate verification token and 7-day expiration
    verification_token = secrets.token_urlsafe(32)
    token_expires_at = datetime.now() + timedelta(days=7)

    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable")
    try:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT a.agent_id, u.full_name AS agent_name, u.email AS agent_email
                FROM agents a
                JOIN users u ON a.user_id = u.user_id
                WHERE a.user_id = %s
            """, (user_id,))
            ag = cur.fetchone()
            if not ag:
                raise ValueError("Agent profile not found")
            agent_id = ag["agent_id"]
            agent_name = ag["agent_name"]

            cur.execute("""
                INSERT INTO agent_experience
                (agent_id, job_title, company, work_category, description,
                 supervisor_name, supervisor_email, supervisor_phone,
                 start_date, end_date, is_current,
                 verification_status, verification_token, token_expires_at, created_at)
                VALUES
                (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'PENDING', %s, %s, NOW())
            """, (
                agent_id, job_title, company, work_category, description,
                supervisor_name, supervisor_email, supervisor_phone,
                start_date, end_date, 1 if is_current else 0,
                verification_token, token_expires_at
            ))
            exp_id = cur.lastrowid

            cur.execute("""
                INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                VALUES (%s, 'EXPERIENCE_SUBMITTED', 'agent_experience', %s, 'Submitted work experience with supervisor reference for verification', NOW())
            """, (user_id, exp_id))

            conn.commit()

            return {
                "experience_id": exp_id,
                "verification_status": "PENDING",
                "verification_token": verification_token,
                "verification_link": f"http://localhost:5173/verify-experience?token={verification_token}",
                "supervisor_name": supervisor_name,
                "supervisor_email": supervisor_email,
                "supervisor_phone": supervisor_phone
            }
    except Exception as e:
        conn.rollback()
        raise
    finally:
        conn.close()



def delete_agent_experience(user_id, experience_id):
    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable")
    try:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT ae.experience_id, ae.agent_id, ae.verification_status 
                FROM agent_experience ae
                JOIN agents a ON ae.agent_id = a.agent_id
                WHERE ae.experience_id = %s AND a.user_id = %s
            """, (experience_id, user_id))
            row = cur.fetchone()
            if not row:
                raise ValueError("Experience record not found or unauthorized")

            if row["verification_status"] == "VERIFIED":
                raise ValueError("Verified work experience cannot be deleted directly. Contact an administrator.")

            cur.execute("DELETE FROM agent_experience WHERE experience_id = %s", (experience_id,))
            conn.commit()
            return True
    finally:
        conn.close()


def get_agent_certifications_list(user_id):
    conn = get_mysql_connection()
    if not conn:
        return []
    try:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT 
                    ac.agent_certification_id,
                    ac.agent_certification_id AS agent_cert_id,
                    ac.agent_id,
                    ac.certification_id,
                    COALESCE(c.certification_name, ac.issuing_organization, 'Professional Certification') AS certification_name,
                    ac.certificate_number,
                    ac.issuing_organization,
                    ac.credential_url,
                    ac.document_original_name,
                    ac.document_storage_key,
                    ac.document_mime_type,
                    ac.document_size_bytes,
                    ac.document_uploaded_at,
                    ac.issue_date,
                    ac.expiry_date,
                    ac.status,
                    ac.rejection_reason,
                    ac.reviewed_at,
                    ac.created_at,
                    rev.full_name AS reviewer_name,
                    cat.category_name
                FROM agent_certifications ac
                JOIN agents a ON ac.agent_id = a.agent_id
                LEFT JOIN certifications c ON ac.certification_id = c.certification_id
                LEFT JOIN categories cat ON c.category_id = cat.category_id
                LEFT JOIN users rev ON ac.reviewed_by = rev.user_id
                WHERE a.user_id = %s
                ORDER BY ac.created_at DESC
            """, (user_id,))
            rows = []
            today = datetime.now().date()
            for r in cur.fetchall():
                row = serialize_sql_row(r)
                raw_status = (r.get("status") or "PENDING").upper()
                exp_date = r.get("expiry_date")
                
                is_expired = False
                if exp_date:
                    if hasattr(exp_date, "year"):
                        is_expired = exp_date < today
                    elif isinstance(exp_date, str):
                        try:
                            exp_date_obj = datetime.strptime(exp_date[:10], "%Y-%m-%d").date()
                            is_expired = exp_date_obj < today
                        except Exception:
                            is_expired = False

                if is_expired and raw_status in ("VERIFIED", "ACTIVE"):
                    row["status"] = "EXPIRED"
                    row["is_expired"] = True
                else:
                    row["status"] = raw_status
                    row["is_expired"] = is_expired

                row["verification_status"] = row["status"]
                has_doc = bool(row.pop("document_storage_key", None))
                row["has_document"] = has_doc
                rows.append(row)
            return rows
    finally:
        conn.close()


def create_agent_certification(user_id, cert_data, doc_meta=None):
    cert_id = cert_data.get("certification_id")
    custom_name = str(cert_data.get("certification_name", "")).strip()
    issuing_org = str(cert_data.get("issuing_organization", "")).strip()
    cert_number = str(cert_data.get("certificate_number", "")).strip()
    credential_url = str(cert_data.get("credential_url", "")).strip()
    issue_date = cert_data.get("issue_date")
    expiry_date = cert_data.get("expiry_date")

    if not cert_number:
        raise ValueError("Certificate or Credential ID is required")
    if not issue_date:
        raise ValueError("Issue date is required")

    try:
        i_date = datetime.strptime(str(issue_date), "%Y-%m-%d").date()
        if i_date > datetime.now().date():
            raise ValueError("Issue date cannot be in the future")
    except ValueError as ve:
        raise ValueError(str(ve) if "future" in str(ve) else "Issue date must be in YYYY-MM-DD format")

    if expiry_date:
        try:
            e_date = datetime.strptime(str(expiry_date), "%Y-%m-%d").date()
            if e_date <= i_date:
                raise ValueError("Expiry date must be after issue date")
        except ValueError as ve:
            raise ValueError(str(ve) if "after" in str(ve) else "Expiry date must be in YYYY-MM-DD format")

    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable")
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT agent_id FROM agents WHERE user_id = %s", (user_id,))
            ag = cur.fetchone()
            if not ag:
                raise ValueError("Agent profile not found")
            agent_id = ag["agent_id"]

            final_cert_id = None
            if cert_id:
                cur.execute("SELECT certification_id FROM certifications WHERE certification_id = %s", (int(cert_id),))
                c_row = cur.fetchone()
                if c_row:
                    final_cert_id = c_row["certification_id"]

            if not final_cert_id and custom_name:
                cur.execute(
                    "SELECT certification_id FROM certifications WHERE LOWER(TRIM(certification_name)) = LOWER(%s) LIMIT 1",
                    (custom_name,),
                )
                c_row = cur.fetchone()
                if c_row:
                    final_cert_id = c_row["certification_id"]

            if not final_cert_id:
                cur.execute("SELECT certification_id FROM certifications ORDER BY certification_id ASC LIMIT 1")
                first_cert = cur.fetchone()
                final_cert_id = first_cert["certification_id"] if first_cert else 1

            cur.execute("SELECT agent_certification_id FROM agent_certifications WHERE certificate_number = %s", (cert_number,))
            if cur.fetchone():
                raise ValueError(f"A certificate with credential number '{cert_number}' is already registered")

            doc_orig = doc_meta["original_name"] if doc_meta else None
            doc_key = doc_meta["storage_key"] if doc_meta else None
            doc_mime = doc_meta["mime_type"] if doc_meta else None
            doc_size = doc_meta["size_bytes"] if doc_meta else None
            doc_sha256 = doc_meta.get("sha256") if doc_meta else None
            doc_uploader = user_id if doc_meta else None

            cur.execute("""
                INSERT INTO agent_certifications
                (agent_id, certification_id, certificate_number, issuing_organization, credential_url,
                 document_original_name, document_storage_key, document_mime_type, document_size_bytes, document_sha256,
                 document_uploaded_at, document_uploaded_by,
                 issue_date, expiry_date, status, created_at)
                VALUES
                (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'PENDING', NOW())
            """, (
                agent_id,
                final_cert_id,
                cert_number,
                issuing_org or custom_name or "Accredited Body",
                credential_url or None,
                doc_orig,
                doc_key,
                doc_mime,
                doc_size,
                doc_sha256,
                datetime.now() if doc_meta else None,
                doc_uploader,
                issue_date,
                expiry_date or None,
            ))
            new_id = cur.lastrowid

            cur.execute("""
                INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                VALUES (%s, 'CERTIFICATION_SUBMITTED', 'agent_certifications', %s, 'Submitted certification for verification', NOW())
            """, (user_id, new_id))

            if doc_meta:
                cur.execute("""
                    INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                    VALUES (%s, 'CERTIFICATION_DOCUMENT_UPLOADED', 'agent_certifications', %s, %s, NOW())
                """, (user_id, new_id, f"Uploaded supporting certificate document ({doc_mime}, {doc_size} bytes)"))
                if doc_sha256:
                    from backend.skills_and_docs import detect_and_log_duplicate_document
                    detect_and_log_duplicate_document(cur, user_id, new_id, agent_id, doc_sha256)

            conn.commit()
            return {
                "agent_certification_id": new_id,
                "agent_cert_id": new_id,
                "status": "PENDING",
                "has_document": bool(doc_meta),
                "document_original_name": doc_orig,
            }
    except Exception as e:
        conn.rollback()
        raise
    finally:
        conn.close()


def delete_agent_certification(user_id, cert_id):
    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable")
    try:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT ac.agent_certification_id, ac.agent_id, ac.status, ac.expiry_date, ac.document_storage_key
                FROM agent_certifications ac
                JOIN agents a ON ac.agent_id = a.agent_id
                WHERE ac.agent_certification_id = %s AND a.user_id = %s
            """, (cert_id, user_id))
            row = cur.fetchone()
            if not row:
                raise ValueError("Certification record not found or unauthorized")

            raw_status = (row.get("status") or "").upper()
            exp_date = row.get("expiry_date")
            is_expired = False
            if exp_date:
                today = datetime.now().date()
                if hasattr(exp_date, "year"):
                    is_expired = exp_date < today
                elif isinstance(exp_date, str):
                    try:
                        exp_date_obj = datetime.strptime(exp_date[:10], "%Y-%m-%d").date()
                        is_expired = exp_date_obj < today
                    except Exception:
                        is_expired = False

            # Active, non-expired verified credentials cannot be deleted directly by the candidate
            if raw_status in ("ACTIVE", "VERIFIED") and not is_expired:
                raise ValueError("Active verified credentials cannot be deleted directly. Contact an administrator.")

            cur.execute("DELETE FROM agent_certifications WHERE agent_certification_id = %s", (cert_id,))
            cur.execute("""
                INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                VALUES (%s, 'CERTIFICATION_REMOVED', 'agent_certifications', %s, 'Removed certification record', NOW())
            """, (user_id, cert_id))
            conn.commit()
            if row.get("document_storage_key"):
                from backend.file_security import delete_certificate_file
                delete_certificate_file(row["document_storage_key"])
            return True
    finally:
        conn.close()


def get_admin_pending_verifications():
    conn = get_mysql_connection()
    if not conn:
        return {"certifications": [], "experiences": []}
    try:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT 
                    ac.agent_certification_id,
                    ac.agent_certification_id AS agent_cert_id,
                    ac.agent_id,
                    u.full_name AS agent_name,
                    u.email AS agent_email,
                    a.experience_months AS agent_experience_months,
                    a.location AS agent_location,
                    a.availability_status AS agent_availability_status,
                    COALESCE(c.certification_name, ac.issuing_organization, 'Certification') AS certification_name,
                    ac.certificate_number,
                    ac.issuing_organization,
                    ac.credential_url,
                    ac.document_original_name,
                    ac.document_storage_key,
                    ac.document_mime_type,
                    ac.document_size_bytes,
                    ac.document_sha256,
                    ac.document_uploaded_at,
                    ac.issue_date,
                    ac.expiry_date,
                    ac.status,
                    ac.rejection_reason,
                    ac.created_at AS submitted_at
                FROM agent_certifications ac
                JOIN agents a ON ac.agent_id = a.agent_id
                JOIN users u ON a.user_id = u.user_id
                LEFT JOIN certifications c ON ac.certification_id = c.certification_id
                WHERE ac.status = 'PENDING'
                ORDER BY ac.created_at DESC
            """)
            certs = []
            for r in cur.fetchall():
                item = serialize_sql_row(r)
                item["has_document"] = bool(item.pop("document_storage_key", None))
                certs.append(item)
            if certs:
                from backend.skills_and_docs import attach_duplicate_document_flags
                attach_duplicate_document_flags(cur, certs)

            cur.execute("""
                SELECT 
                    ae.experience_id,
                    ae.agent_id,
                    u.full_name AS agent_name,
                    u.email AS agent_email,
                    ae.job_title,
                    ae.company,
                    ae.work_category,
                    ae.description,
                    ae.supervisor_name,
                    ae.supervisor_email,
                    ae.supervisor_phone,
                    ae.start_date,
                    ae.end_date,
                    ae.is_current,
                    ae.verification_status,
                    ae.rejection_reason,
                    ae.verification_token,
                    ae.token_expires_at,
                    ae.verified_via,
                    ae.supervisor_feedback,
                    ae.created_at AS submitted_at
                FROM agent_experience ae
                JOIN agents a ON ae.agent_id = a.agent_id
                JOIN users u ON a.user_id = u.user_id
                WHERE ae.verification_status = 'PENDING'
                ORDER BY ae.created_at DESC
            """)
            exps = [serialize_sql_row(r) for r in cur.fetchall()]

            return {
                "certifications": certs,
                "experiences": exps,
                "pending_certs_count": len(certs),
                "pending_exps_count": len(exps),
            }
    finally:
        conn.close()


def review_agent_certification(admin_user_id, cert_id, decision, rejection_reason=None):
    if decision not in ("VERIFIED", "REJECTED"):
        raise ValueError("Decision must be 'VERIFIED' or 'REJECTED'")
    if decision == "REJECTED" and not rejection_reason:
        raise ValueError("A rejection reason is required when rejecting a certification")

    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable")
    try:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT agent_certification_id, agent_id, certificate_number, status
                FROM agent_certifications
                WHERE agent_certification_id = %s
            """, (cert_id,))
            row = cur.fetchone()
            if not row:
                raise ValueError("Certification record not found")

            agent_id = row["agent_id"]
            new_status = "VERIFIED" if decision == "VERIFIED" else "REJECTED"

            cur.execute("""
                UPDATE agent_certifications
                SET status = %s,
                    rejection_reason = %s,
                    reviewed_by = %s,
                    reviewed_at = NOW(),
                    updated_at = NOW()
                WHERE agent_certification_id = %s
            """, (new_status, rejection_reason if decision == "REJECTED" else None, admin_user_id, cert_id))

            cur.execute("""
                INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                VALUES (%s, %s, 'agent_certifications', %s, %s, NOW())
            """, (admin_user_id, f"CERTIFICATION_{decision}", cert_id, f"Admin marked certification as {decision}: {rejection_reason or 'Approved'}"))

            conn.commit()
            return {"agent_certification_id": cert_id, "status": new_status}
    except Exception as e:
        conn.rollback()
        raise
    finally:
        conn.close()


def review_agent_experience(admin_user_id, exp_id, decision, rejection_reason=None):
    if decision not in ("VERIFIED", "REJECTED"):
        raise ValueError("Decision must be 'VERIFIED' or 'REJECTED'")
    if decision == "REJECTED" and not rejection_reason:
        raise ValueError("A rejection reason is required when rejecting work experience")

    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable")
    try:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT experience_id, agent_id, job_title, company
                FROM agent_experience
                WHERE experience_id = %s
            """, (exp_id,))
            row = cur.fetchone()
            if not row:
                raise ValueError("Experience record not found")

            agent_id = row["agent_id"]
            new_status = "VERIFIED" if decision == "VERIFIED" else "REJECTED"

            cur.execute("""
                UPDATE agent_experience
                SET verification_status = %s,
                    verified_via = 'ADMIN',
                    rejection_reason = %s,
                    reviewed_by = %s,
                    reviewed_at = NOW(),
                    updated_at = NOW()
                WHERE experience_id = %s
            """, (new_status, rejection_reason if decision == "REJECTED" else None, admin_user_id, exp_id))

            calc = calculate_agent_verified_experience(agent_id, cur)

            cur.execute("""
                INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                VALUES (%s, %s, 'agent_experience', %s, %s, NOW())
            """, (admin_user_id, f"EXPERIENCE_{decision}", exp_id, f"Admin marked experience as {decision}. Recalculated verified months: {calc['total_experience_months']}"))

            conn.commit()
            return {"experience_id": exp_id, "verification_status": new_status, "recalculated_months": calc["total_experience_months"]}
    except Exception as e:
        conn.rollback()
        raise
    finally:
        conn.close()


def get_experience_by_verification_token(token):
    """Fetch public details of a work experience record for the supervisor verification screen."""
    if not token or len(token) < 10:
        return None, "Invalid verification token."
    conn = get_mysql_connection()
    if not conn:
        return None, "Database service is temporarily unavailable."
    try:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT ae.experience_id, ae.agent_id, u.full_name AS agent_name,
                       ae.job_title, ae.company, ae.work_category, ae.description,
                       ae.start_date, ae.end_date, ae.is_current,
                       ae.supervisor_name, ae.supervisor_email, ae.supervisor_phone,
                       ae.verification_status, ae.token_expires_at, ae.verified_via,
                       ae.supervisor_feedback
                FROM agent_experience ae
                JOIN agents a ON ae.agent_id = a.agent_id
                JOIN users u ON a.user_id = u.user_id
                WHERE ae.verification_token = %s
            """, (token,))
            row = cur.fetchone()
            if not row:
                return None, "Verification record not found or link is invalid."

            # Check expiration
            if row.get("token_expires_at") and row["token_expires_at"] < datetime.now():
                return None, "This verification link has expired (7-day validity period exceeded)."

            return serialize_sql_row(row), None
    finally:
        conn.close()


def submit_supervisor_experience_review(token, decision, feedback=None, answers=None):
    """
    Process the supervisor's 1-click confirmation or dispute.
    decision: 'CONFIRM' or 'DISPUTE'
    """
    if decision not in ("CONFIRM", "DISPUTE"):
        raise ValueError("Decision must be 'CONFIRM' or 'DISPUTE'")

    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable")
    try:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT ae.experience_id, ae.agent_id, ae.verification_status, ae.token_expires_at,
                       u.full_name AS agent_name, ae.job_title, ae.company
                FROM agent_experience ae
                JOIN agents a ON ae.agent_id = a.agent_id
                JOIN users u ON a.user_id = u.user_id
                WHERE ae.verification_token = %s
            """, (token,))
            row = cur.fetchone()
            if not row:
                raise ValueError("Verification link is invalid or record does not exist.")

            if row["verification_status"] != "PENDING":
                raise ValueError(f"This experience record has already been reviewed (Current status: {row['verification_status']}).")

            if row.get("token_expires_at") and row["token_expires_at"] < datetime.now():
                raise ValueError("This verification link has expired.")

            exp_id = row["experience_id"]
            agent_id = row["agent_id"]
            agent_name = row["agent_name"]

            new_status = "VERIFIED" if decision == "CONFIRM" else "REJECTED"
            rej_reason = feedback if decision == "DISPUTE" else None

            cur.execute("""
                UPDATE agent_experience
                SET verification_status = %s,
                    verified_via = 'SUPERVISOR_REFERENCE',
                    supervisor_feedback = %s,
                    rejection_reason = %s,
                    reviewed_at = NOW(),
                    updated_at = NOW()
                WHERE experience_id = %s
            """, (new_status, feedback, rej_reason, exp_id))

            recalculated_months = 0
            if decision == "CONFIRM":
                calc = calculate_agent_verified_experience(agent_id, cur)
                recalculated_months = calc.get("total_experience_months", 0)

            action = "EXPERIENCE_VERIFIED_BY_SUPERVISOR" if decision == "CONFIRM" else "EXPERIENCE_DISPUTED_BY_SUPERVISOR"
            desc = (
                f"Supervisor confirmed employment for {agent_name} at {row['company']}. Recalculated verified months: {recalculated_months}."
                if decision == "CONFIRM"
                else f"Supervisor disputed employment for {agent_name} at {row['company']}. Note: {feedback or 'None'}"
            )
            # Use user_id 1 (system/admin) for audit log
            cur.execute("""
                INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                VALUES (1, %s, 'agent_experience', %s, %s, NOW())
            """, (action, exp_id, desc))

            conn.commit()
            return {
                "experience_id": exp_id,
                "verification_status": new_status,
                "recalculated_months": recalculated_months,
                "agent_name": agent_name,
                "decision": decision
            }
    except Exception as e:
        conn.rollback()
        raise
    finally:
        conn.close()


def resend_supervisor_experience_email(experience_id, requester_user_id=None):
    """Generate a refreshed token and resend verification email to the supervisor."""
    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable")
    try:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT ae.experience_id, ae.supervisor_name, ae.supervisor_email,
                       ae.job_title, ae.company, ae.start_date, ae.end_date, ae.is_current,
                       ae.verification_status, u.full_name AS agent_name
                FROM agent_experience ae
                JOIN agents a ON ae.agent_id = a.agent_id
                JOIN users u ON a.user_id = u.user_id
                WHERE ae.experience_id = %s
            """, (experience_id,))
            row = cur.fetchone()
            if not row:
                raise ValueError("Experience record not found")

            if row["verification_status"] != "PENDING":
                raise ValueError(f"Cannot resend verification: record is already {row['verification_status']}.")

            if not row.get("supervisor_email"):
                raise ValueError("No supervisor email is associated with this experience entry.")

            new_token = secrets.token_urlsafe(32)
            new_expires = datetime.now() + timedelta(days=7)

            cur.execute("""
                UPDATE agent_experience
                SET verification_token = %s, token_expires_at = %s, updated_at = NOW()
                WHERE experience_id = %s
            """, (new_token, new_expires, experience_id))
            conn.commit()

            verification_link = f"http://localhost:5173/verify-experience?token={new_token}"
            from backend.email_service import send_supervisor_verification_email
            email_sent = send_supervisor_verification_email(
                supervisor_email=row["supervisor_email"],
                supervisor_name=row.get("supervisor_name"),
                agent_name=row["agent_name"],
                company=row["company"],
                job_title=row["job_title"],
                start_date=str(row["start_date"]),
                end_date_str="Present" if row["is_current"] else str(row["end_date"]),
                verification_link=verification_link
            )

            return {
                "experience_id": experience_id,
                "verification_link": verification_link,
                "email_dispatched": email_sent
            }
    finally:
        conn.close()
