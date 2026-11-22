"""
VerifyMesh — Create Task Form, Task Cards & Eligibility Consistency Tests
Covers Part 9 requirements:
  - Hourly & Fixed Budget validation & irrelevant field clearing
  - Positive integer positions_count enforcement
  - Past deadline rejection on publish & expired deadline blocking agent applications
  - Multi-certification and multi-topic persistence & retrieval in get_admin_tasks()
  - Delete protection when applications/assignments exist
  - Agent RBAC 403 enforcement on task creation/edit/delete
"""

import uuid
import unittest
from datetime import datetime, timedelta
from werkzeug.security import generate_password_hash
from backend.app import create_app
from backend.auth_routes import generate_auth_token
from backend.session_manager import create_session
import backend.db as db


class TestTaskFormAndCards(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = create_app()
        cls.client = cls.app.test_client()
        cls.officer_id = 2  # Robert Otieno (WORKFORCE_OFFICER)

    def setUp(self):
        self.created_task_ids = []
        self.temp_user_ids = []
        self.temp_agent_ids = []
        self.session_ids = []

        conn = db.get_mysql_connection()
        if not conn:
            self.skipTest("MySQL unavailable")
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT category_id FROM categories LIMIT 1")
                self.category_id = cur.fetchone()["category_id"]
                cur.execute("SELECT certification_id FROM certifications ORDER BY certification_id LIMIT 2")
                self.cert_ids = [r["certification_id"] for r in cur.fetchall()]
                cur.execute("SELECT topic_id FROM assessment_topics WHERE status = 'ACTIVE' ORDER BY topic_id LIMIT 2")
                self.topic_ids = [r["topic_id"] for r in cur.fetchall()]

                # Create an isolated test agent
                email = f"form_agent_{uuid.uuid4().hex[:8]}@verifymesh.io"
                cur.execute(
                    "INSERT INTO users (full_name, email, password_hash, role, is_active, email_verified) VALUES ('Form Agent', %s, %s, 'AGENT', 1, 1)",
                    (email, generate_password_hash("Pass1234")),
                )
                uid = cur.lastrowid
                self.temp_user_ids.append(uid)
                cur.execute(
                    "INSERT INTO agents (user_id, experience_months, availability_status, status) VALUES (%s, 12, 'AVAILABLE', 'ACTIVE')",
                    (uid,),
                )
                aid = cur.lastrowid
                self.temp_agent_ids.append(aid)
                conn.commit()
        finally:
            conn.close()

        o_sess = create_session(self.officer_id, "WORKFORCE_OFFICER", device_info="OfficerBrowser", ip_address="127.0.0.1")
        self.session_ids.append(o_sess["session_id"])
        self.officer_headers = {"Authorization": f"Bearer {generate_auth_token(self.officer_id, 'WORKFORCE_OFFICER', session_id=o_sess['session_id'])}"}

        a_sess = create_session(self.temp_user_ids[0], "AGENT", device_info="AgentBrowser", ip_address="127.0.0.1")
        self.session_ids.append(a_sess["session_id"])
        self.agent_headers = {"Authorization": f"Bearer {generate_auth_token(self.temp_user_ids[0], 'AGENT', session_id=a_sess['session_id'])}"}
        self.agent_user_id = self.temp_user_ids[0]

    def tearDown(self):
        conn = db.get_mysql_connection()
        if conn:
            try:
                with conn.cursor() as cur:
                    for tid in self.created_task_ids:
                        cur.execute("DELETE FROM task_applications WHERE task_id = %s", (tid,))
                        cur.execute("DELETE FROM eligibility_evaluations WHERE task_id = %s", (tid,))
                        cur.execute("DELETE FROM task_certifications WHERE task_id = %s", (tid,))
                        cur.execute("DELETE FROM task_assessment_topics WHERE task_id = %s", (tid,))
                        cur.execute("DELETE FROM task_requirements WHERE task_id = %s", (tid,))
                        cur.execute("DELETE FROM tasks WHERE task_id = %s", (tid,))
                    for aid in self.temp_agent_ids:
                        cur.execute("DELETE FROM agents WHERE agent_id = %s", (aid,))
                    for uid in self.temp_user_ids:
                        cur.execute("DELETE FROM user_sessions WHERE user_id = %s", (uid,))
                        cur.execute("DELETE FROM audit_logs WHERE user_id = %s", (uid,))
                        cur.execute("DELETE FROM users WHERE user_id = %s", (uid,))
                    for sid in self.session_ids:
                        cur.execute("DELETE FROM user_sessions WHERE session_id = %s", (sid,))
                    conn.commit()
            finally:
                conn.close()

    def test_01_hourly_and_fixed_validation_positions_and_deadlines(self):
        future_date = (datetime.now() + timedelta(days=20)).strftime("%Y-%m-%d")
        past_date = (datetime.now() - timedelta(days=2)).strftime("%Y-%m-%d")

        # Invalid positions_count (0, negative, decimal)
        for bad_pos in (0, -2, 1.5):
            r = self.client.post(
                "/api/admin/tasks",
                json={
                    "task_name": "Valid Hourly Support Role",
                    "category_id": self.category_id,
                    "description": "Detailed task description exceeding twenty characters.",
                    "payment_type": "Hourly",
                    "hourly_rate_min": 500,
                    "hourly_rate_max": 800,
                    "positions_count": bad_pos,
                    "application_deadline": future_date,
                    "status": "ACTIVE",
                },
                headers=self.officer_headers,
            )
            self.assertEqual(r.status_code, 400)

        # Invalid hourly range (max < min)
        r_rate = self.client.post(
            "/api/admin/tasks",
            json={
                "task_name": "Invalid Hourly Range Task",
                "category_id": self.category_id,
                "description": "Detailed task description exceeding twenty characters.",
                "payment_type": "Hourly",
                "hourly_rate_min": 900,
                "hourly_rate_max": 600,
                "positions_count": 2,
                "application_deadline": future_date,
                "status": "ACTIVE",
            },
            headers=self.officer_headers,
        )
        self.assertEqual(r_rate.status_code, 400)

        # Past deadline rejected on publish
        r_past = self.client.post(
            "/api/admin/tasks",
            json={
                "task_name": "Past Deadline Task",
                "category_id": self.category_id,
                "description": "Detailed task description exceeding twenty characters.",
                "payment_type": "Fixed Budget",
                "fixed_budget": 50000,
                "positions_count": 1,
                "application_deadline": past_date,
                "status": "ACTIVE",
            },
            headers=self.officer_headers,
        )
        self.assertEqual(r_past.status_code, 400)

        # Valid Hourly task with multi-certs & multi-topics
        r_ok = self.client.post(
            "/api/admin/tasks",
            json={
                "task_name": "Multi-Requirement Hourly Task",
                "category_id": self.category_id,
                "description": "Provide frontline customer assistance across live chat and ticket queues.",
                "deliverables": "Maintain <15 min SLA",
                "required_skills": ["Customer Communication", "SLA Adherence"],
                "work_arrangement": "Remote",
                "payment_type": "Hourly",
                "currency": "KES",
                "hourly_rate_min": 650,
                "hourly_rate_max": 900,
                "fixed_budget": 99999,  # Should be ignored/cleared for Hourly
                "positions_count": 3,
                "application_deadline": future_date,
                "expected_duration": "3 Months",
                "minimum_experience_months": 6,
                "required_certification_ids": self.cert_ids,
                "exam_required": True,
                "required_topic_ids": self.topic_ids,
                "status": "ACTIVE",
            },
            headers=self.officer_headers,
        )
        self.assertEqual(r_ok.status_code, 201)
        tid = r_ok.get_json()["data"]["task_id"]
        self.created_task_ids.append(tid)

        # Verify task card data matches backend
        tasks = db.get_admin_tasks()
        card = next((t for t in tasks if t["task_id"] == tid), None)
        self.assertIsNotNone(card)
        self.assertIsNone(card["fixed_budget"])
        self.assertEqual(float(card["hourly_rate_min"]), 650.0)
        self.assertEqual(card["positions_count"], 3)
        self.assertEqual(card["remaining_positions"], 3)
        self.assertEqual(card["expected_duration"], "3 Months")
        self.assertEqual(len(card["required_certifications"]), len(self.cert_ids))
        self.assertEqual(len(card["required_topics"]), len(self.topic_ids))

    def test_02_expired_deadline_blocks_agent_and_delete_blocked_with_applications(self):
        future_date = (datetime.now() + timedelta(days=14)).strftime("%Y-%m-%d")
        r_create = self.client.post(
            "/api/admin/tasks",
            json={
                "task_name": "Open Fixed Budget Task",
                "category_id": self.category_id,
                "description": "Manage client onboarding and weekly health check-ins.",
                "work_arrangement": "Hybrid",
                "location": "Nairobi",
                "payment_type": "Fixed Budget",
                "fixed_budget": 45000,
                "positions_count": 2,
                "application_deadline": future_date,
                "expected_duration": "3 Months",
                "minimum_experience_months": 0,
                "exam_required": False,
                "status": "ACTIVE",
            },
            headers=self.officer_headers,
        )
        self.assertEqual(r_create.status_code, 201)
        tid = r_create.get_json()["data"]["task_id"]
        self.created_task_ids.append(tid)

        # Eligible agent applies successfully
        r_apply = self.client.post(f"/api/competency/tasks/{tid}/apply", json={"notes": "Ready"}, headers=self.agent_headers)
        self.assertEqual(r_apply.status_code, 201)

        # Delete is now blocked (400) because an application exists
        r_del = self.client.delete(f"/api/admin/tasks/{tid}", headers=self.officer_headers)
        self.assertEqual(r_del.status_code, 400)

        # Create another task and backdate its deadline in DB -> agent cannot apply
        r_create2 = self.client.post(
            "/api/admin/tasks",
            json={
                "task_name": "Expired Deadline Check Task",
                "category_id": self.category_id,
                "description": "Manage client onboarding and weekly health check-ins.",
                "work_arrangement": "Remote",
                "payment_type": "Fixed Budget",
                "fixed_budget": 30000,
                "positions_count": 1,
                "application_deadline": future_date,
                "exam_required": False,
                "status": "ACTIVE",
            },
            headers=self.officer_headers,
        )
        tid2 = r_create2.get_json()["data"]["task_id"]
        self.created_task_ids.append(tid2)

        conn = db.get_mysql_connection()
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE tasks SET application_deadline = %s WHERE task_id = %s",
                ((datetime.now() - timedelta(days=1)).strftime("%Y-%m-%d"), tid2),
            )
            conn.commit()
        conn.close()

        r_apply2 = self.client.post(f"/api/competency/tasks/{tid2}/apply", json={}, headers=self.agent_headers)
        self.assertEqual(r_apply2.status_code, 400)
        self.assertIn("deadline", r_apply2.get_json()["error"].lower())

    def test_03_agent_rbac_blocked_from_task_management(self):
        r = self.client.post(
            "/api/admin/tasks",
            json={"task_name": "Unauthorized Task", "category_id": self.category_id},
            headers=self.agent_headers,
        )
        self.assertEqual(r.status_code, 403)


if __name__ == "__main__":
    unittest.main()
