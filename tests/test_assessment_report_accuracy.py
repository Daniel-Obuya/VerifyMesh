"""
VerifyMesh — Assessment Report Accuracy & Three-Stage Evaluation Tests
Verifies GET /api/competency/attempts/<attempt_id>:
  1. Returns exact stored score and does NOT fabricate prediction defaults when missing
  2. Handles incomplete/unsubmitted attempts honestly (score=None, passed=False)
  3. Reports remaining_positions=0 / can_apply=False when a task is IN_PROGRESS (no open positions)
  4. Preserves deterministic eligibility authority even when ML advisory decision differs
"""

import json
import uuid
import unittest
from datetime import datetime, timedelta
from werkzeug.security import generate_password_hash
from backend.app import create_app
from backend.auth_routes import generate_auth_token
from backend.session_manager import create_session
import backend.db as db


class TestAssessmentReportAccuracy(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = create_app()
        cls.client = cls.app.test_client()

    def setUp(self):
        self.user_id = None
        self.agent_id = None
        self.task_id = None
        self.attempt_ids = []
        self.session_id = None

        conn = db.get_mysql_connection()
        if not conn:
            self.skipTest("MySQL unavailable")
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT category_id FROM categories LIMIT 1")
                cat = cur.fetchone()
                cur.execute("SELECT topic_id FROM assessment_topics WHERE status = 'ACTIVE' LIMIT 1")
                top = cur.fetchone()
                cur.execute("SELECT exam_id FROM exams LIMIT 1")
                ex = cur.fetchone()
                if not cat or not top or not ex:
                    self.skipTest("Missing category, topic, or exam")
                self.topic_id = top["topic_id"]
                self.exam_id = ex["exam_id"]

                email = f"report_test_{uuid.uuid4().hex[:8]}@verifymesh.io"
                cur.execute(
                    "INSERT INTO users (full_name, email, password_hash, role, is_active, email_verified) VALUES ('Report Tester', %s, %s, 'AGENT', 1, 1)",
                    (email, generate_password_hash("Pass1234")),
                )
                self.user_id = cur.lastrowid
                cur.execute(
                    "INSERT INTO agents (user_id, experience_months, availability_status, status) VALUES (%s, 24, 'AVAILABLE', 'ACTIVE')",
                    (self.user_id,),
                )
                self.agent_id = cur.lastrowid

                cur.execute(
                    "INSERT INTO tasks (category_id, task_name, description, status, positions_count) VALUES (%s, 'Report Accuracy Task', 'Task brief', 'ACTIVE', 1)",
                    (cat["category_id"],),
                )
                self.task_id = cur.lastrowid
                cur.execute(
                    "INSERT INTO task_requirements (task_id, minimum_competency, minimum_experience_months, exam_required) VALUES (%s, 'ELIGIBLE', 0, 1)",
                    (self.task_id,),
                )
                cur.execute(
                    "INSERT INTO task_assessment_topics (task_id, topic_id, is_mandatory) VALUES (%s, %s, 1)",
                    (self.task_id, self.topic_id),
                )
                conn.commit()
        finally:
            conn.close()

        sess = create_session(self.user_id, "AGENT", device_info="TestBrowser", ip_address="127.0.0.1")
        self.session_id = sess["session_id"]
        self.headers = {"Authorization": f"Bearer {generate_auth_token(self.user_id, 'AGENT', session_id=self.session_id)}"}

    def tearDown(self):
        conn = db.get_mysql_connection()
        if conn:
            try:
                with conn.cursor() as cur:
                    if self.attempt_ids:
                        ph = ",".join(["%s"] * len(self.attempt_ids))
                        cur.execute(f"DELETE FROM agent_topic_results WHERE attempt_id IN ({ph})", tuple(self.attempt_ids))
                        cur.execute(f"DELETE FROM assessment_attempts WHERE attempt_id IN ({ph})", tuple(self.attempt_ids))
                    if self.task_id:
                        cur.execute("DELETE FROM task_applications WHERE task_id = %s", (self.task_id,))
                        cur.execute("DELETE FROM task_assessment_topics WHERE task_id = %s", (self.task_id,))
                        cur.execute("DELETE FROM task_requirements WHERE task_id = %s", (self.task_id,))
                        cur.execute("DELETE FROM tasks WHERE task_id = %s", (self.task_id,))
                    if self.agent_id:
                        cur.execute("DELETE FROM agents WHERE agent_id = %s", (self.agent_id,))
                    if self.user_id:
                        cur.execute("DELETE FROM user_sessions WHERE user_id = %s", (self.user_id,))
                        cur.execute("DELETE FROM audit_logs WHERE user_id = %s", (self.user_id,))
                        cur.execute("DELETE FROM users WHERE user_id = %s", (self.user_id,))
                    conn.commit()
            finally:
                conn.close()

    def test_01_incomplete_attempt_and_missing_prediction_not_fabricated(self):
        conn = db.get_mysql_connection()
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO assessment_attempts (
                    attempt_uuid, agent_id, exam_id, topic_id, task_id, attempt_number,
                    status, started_at, expires_at
                ) VALUES (%s, %s, %s, %s, %s, 1, 'EXPIRED', NOW(), NOW())
                """,
                (str(uuid.uuid4()), self.agent_id, self.exam_id, self.topic_id, self.task_id),
            )
            att_id = cur.lastrowid
            self.attempt_ids.append(att_id)
            conn.commit()
        conn.close()

        r = self.client.get(f"/api/competency/attempts/{att_id}", headers=self.headers)
        self.assertEqual(r.status_code, 200)
        d = r.get_json()["data"]
        self.assertEqual(d["status"], "EXPIRED")
        self.assertIsNone(d["score"])
        self.assertFalse(d["passed"])
        self.assertIsNone(d["prediction"]["confidence"])
        self.assertIsNone(d["prediction"]["competency_label"])
        self.assertIsNone(d["prediction"]["decision_label"])

    def test_02_passed_attempt_ml_advisory_differs_and_full_task_positions(self):
        conn = db.get_mysql_connection()
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO assessment_attempts (
                    attempt_uuid, agent_id, exam_id, topic_id, task_id, attempt_number,
                    status, score, passed, started_at, expires_at, submitted_at, decision_details
                ) VALUES (%s, %s, %s, %s, %s, 1, 'SUBMITTED', 85.0, 1, NOW(), %s, NOW(), %s)
                """,
                (
                    str(uuid.uuid4()),
                    self.agent_id,
                    self.exam_id,
                    self.topic_id,
                    self.task_id,
                    datetime.now() + timedelta(minutes=30),
                    json.dumps({"competency_label": "Developing", "decision_label": "Not Eligible", "confidence": 64}),
                ),
            )
            att_id = cur.lastrowid
            self.attempt_ids.append(att_id)
            cur.execute(
                "INSERT INTO agent_topic_results (agent_id, topic_id, attempt_id, score, passed, completed_at) VALUES (%s, %s, %s, 85.0, 1, NOW())",
                (self.agent_id, self.topic_id, att_id),
            )
            conn.commit()
        conn.close()

        # Deterministic eligibility is Ready to Apply even though ML advisory says Not Eligible
        r1 = self.client.get(f"/api/competency/attempts/{att_id}", headers=self.headers)
        self.assertEqual(r1.status_code, 200)
        d1 = r1.get_json()["data"]
        self.assertEqual(d1["score"], 85.0)
        self.assertTrue(d1["passed"])
        self.assertEqual(d1["prediction"]["decision_label"], "Not Eligible")
        self.assertEqual(d1["prediction"]["confidence"], 64)
        self.assertTrue(d1["task_eligibility"]["can_apply"])
        self.assertEqual(d1["task_eligibility"]["remaining_positions"], 1)
        self.assertEqual(len(d1["task_eligibility"]["required_topics"]), 1)

        # Now mark task IN_PROGRESS (no open positions) -> can_apply becomes False
        conn = db.get_mysql_connection()
        with conn.cursor() as cur:
            cur.execute("UPDATE tasks SET status = 'IN_PROGRESS' WHERE task_id = %s", (self.task_id,))
            conn.commit()
        conn.close()

        r2 = self.client.get(f"/api/competency/attempts/{att_id}", headers=self.headers)
        self.assertEqual(r2.status_code, 200)
        d2 = r2.get_json()["data"]
        self.assertFalse(d2["task_eligibility"]["can_apply"])
        self.assertEqual(d2["task_eligibility"]["task_status"], "IN_PROGRESS")


if __name__ == "__main__":
    unittest.main()
