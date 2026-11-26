"""
Stage 5 Integration & Verification Suite:
Persistent In-App Notifications & Lifecycle Triggers.

Strictly creates isolated temporary users/agents/tasks in setUp and cleans them
up in tearDown without mutating any live production/seed records (such as
task #278, agent #1, application #262, or assignment #1).
"""

import os
import sys
import unittest
import uuid

from werkzeug.security import generate_password_hash

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import backend.db as db
from backend.app import create_app
from backend.auth_routes import generate_auth_token


class TestStage5Notifications(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = create_app()
        cls.client = cls.app.test_client()

        conn = db.get_mysql_connection()
        if not conn:
            raise unittest.SkipTest("MySQL connection unavailable.")
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT user_id, role FROM users WHERE role IN ('WORKFORCE_OFFICER', 'Workforce Officer') AND is_active = 1 ORDER BY user_id ASC LIMIT 1"
                )
                officer = cur.fetchone()
                if not officer:
                    raise unittest.SkipTest("Workforce Officer user missing.")
                cls.officer_id = officer["user_id"]
                cls.officer_role = officer["role"]

                cur.execute("SELECT category_id FROM categories ORDER BY category_id ASC LIMIT 1")
                cls.category_id = cur.fetchone()["category_id"]
        finally:
            conn.close()

        cls.officer_headers = {
            "Authorization": f"Bearer {generate_auth_token(cls.officer_id, cls.officer_role)}"
        }

    def setUp(self):
        self.created_task_ids = []
        self.temp_user_ids = []
        self.temp_agent_ids = []

    def tearDown(self):
        conn = db.get_mysql_connection()
        if not conn:
            return
        try:
            with conn.cursor() as cur:
                for uid in self.temp_user_ids:
                    cur.execute("DELETE FROM notifications WHERE user_id = %s", (uid,))
                for aid in self.temp_agent_ids:
                    cur.execute("DELETE FROM task_assignments WHERE agent_id = %s", (aid,))
                    cur.execute("DELETE FROM eligibility_evaluations WHERE agent_id = %s", (aid,))
                    cur.execute("DELETE FROM stage2_inference_logs WHERE agent_id = %s", (aid,))
                    cur.execute("DELETE FROM task_applications WHERE agent_id = %s", (aid,))
                    cur.execute("DELETE FROM agent_experience WHERE agent_id = %s", (aid,))
                    cur.execute("DELETE FROM agent_certifications WHERE agent_id = %s", (aid,))
                for tid in self.created_task_ids:
                    cur.execute("DELETE FROM notifications WHERE related_task_id = %s", (tid,))
                    cur.execute("DELETE FROM task_assignments WHERE task_id = %s", (tid,))
                    cur.execute("DELETE FROM eligibility_evaluations WHERE task_id = %s", (tid,))
                    cur.execute("DELETE FROM stage2_inference_logs WHERE task_id = %s", (tid,))
                    cur.execute("DELETE FROM task_applications WHERE task_id = %s", (tid,))
                    cur.execute("DELETE FROM task_assessment_topics WHERE task_id = %s", (tid,))
                    cur.execute("DELETE FROM task_certifications WHERE task_id = %s", (tid,))
                    cur.execute("DELETE FROM task_skills WHERE task_id = %s", (tid,))
                    cur.execute("DELETE FROM task_requirements WHERE task_id = %s", (tid,))
                    cur.execute("DELETE FROM tasks WHERE task_id = %s", (tid,))
                for aid in self.temp_agent_ids:
                    cur.execute("DELETE FROM agents WHERE agent_id = %s", (aid,))
                for uid in self.temp_user_ids:
                    cur.execute("DELETE FROM audit_logs WHERE user_id = %s", (uid,))
                    cur.execute("DELETE FROM user_sessions WHERE user_id = %s", (uid,))
                    cur.execute("DELETE FROM users WHERE user_id = %s", (uid,))
                conn.commit()
        finally:
            conn.close()

    def _create_isolated_agent(self, name_prefix="Stage5 Agent"):
        uid_hex = uuid.uuid4().hex[:8]
        email = f"stage5_notif_{uid_hex}@verifymesh.io"
        conn = db.get_mysql_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO users (full_name, email, password_hash, role, is_active, email_verified)
                    VALUES (%s, %s, %s, 'AGENT', 1, 1)
                    """,
                    (f"{name_prefix} {uid_hex}", email, generate_password_hash("StrongPass!2026")),
                )
                uid = cur.lastrowid
                cur.execute(
                    """
                    INSERT INTO agents (user_id, education, experience_months, availability_status, status)
                    VALUES (%s, 'Bachelor of Science', 12, 'AVAILABLE', 'ACTIVE')
                    """,
                    (uid,),
                )
                aid = cur.lastrowid
                cur.execute(
                    """
                    INSERT INTO agent_experience (
                        agent_id, job_title, company, work_category, start_date, end_date, verification_status
                    ) VALUES (%s, 'Operations Specialist', 'QA Partner Ltd', 'Customer Service', '2024-01-01', '2025-06-30', 'VERIFIED')
                    """,
                    (aid,),
                )
                conn.commit()
                self.temp_user_ids.append(uid)
                self.temp_agent_ids.append(aid)
                headers = {"Authorization": f"Bearer {generate_auth_token(uid, 'Agent')}"}
                return uid, aid, headers
        finally:
            conn.close()

    def _create_isolated_task(self, title="Stage 5 Notification QA Task"):
        payload = {
            "task_name": title,
            "employer_name": "VerifyMesh QA Org",
            "category_id": self.category_id,
            "role_purpose": "Verify Stage 5 notifications and lifecycle links.",
            "description": "Operational task specification created exclusively for isolated Stage 5 notification tests.",
            "work_arrangement": "Remote",
            "payment_type": "Fixed Budget",
            "currency": "KES",
            "fixed_budget": 50000,
            "positions_count": 1,
            "application_deadline": "2028-12-31",
            "minimum_experience_months": 0,
            "required_certification_ids": [],
            "exam_required": False,
            "required_topics_config": [],
            "status": "ACTIVE",
        }
        res = self.client.post("/api/admin/tasks", headers=self.officer_headers, json=payload)
        self.assertEqual(res.status_code, 201, res.get_data(as_text=True))
        tid = res.get_json()["data"]["task_id"]
        self.created_task_ids.append(tid)
        return tid

    def test_1_lifecycle_triggers_and_api_read_isolation(self):
        uid1, _aid1, headers1 = self._create_isolated_agent("Stage5 Primary")
        uid2, _aid2, headers2 = self._create_isolated_agent("Stage5 Other")

        task_complete_id = self._create_isolated_task("Stage 5 Complete Lifecycle Task")
        task_cancel_id = self._create_isolated_task("Stage 5 Cancel Lifecycle Task")

        # Apply to both tasks
        res_apply_1 = self.client.post(f"/api/competency/tasks/{task_complete_id}/apply", headers=headers1, json={})
        self.assertEqual(res_apply_1.status_code, 201, res_apply_1.get_data(as_text=True))
        app1_id = res_apply_1.get_json()["data"]["application_id"]

        res_apply_2 = self.client.post(f"/api/competency/tasks/{task_cancel_id}/apply", headers=headers1, json={})
        self.assertEqual(res_apply_2.status_code, 201, res_apply_2.get_data(as_text=True))
        app2_id = res_apply_2.get_json()["data"]["application_id"]

        # Review -> Shortlist -> Assign -> Complete (Task 1)
        res_rev = self.client.post(
            f"/api/admin/applications/{app1_id}/status",
            headers=self.officer_headers,
            json={"status": "Under Review", "notes": "Reviewing applicant."},
        )
        self.assertEqual(res_rev.status_code, 200, res_rev.get_data(as_text=True))

        res_short = self.client.post(
            f"/api/admin/applications/{app1_id}/status",
            headers=self.officer_headers,
            json={"status": "Shortlisted", "notes": "Shortlisted for assignment."},
        )
        self.assertEqual(res_short.status_code, 200, res_short.get_data(as_text=True))

        res_assign_1 = self.client.post(
            f"/api/admin/applications/{app1_id}/assign",
            headers=self.officer_headers,
            json={"assignment_instructions": "Execute QA checklist and submit weekly log."},
        )
        self.assertEqual(res_assign_1.status_code, 200, res_assign_1.get_data(as_text=True))
        asg1_id = res_assign_1.get_json()["data"]["assignment_id"]

        res_complete_1 = self.client.post(
            f"/api/admin/assignments/{asg1_id}/complete",
            headers=self.officer_headers,
            json={"completion_notes": "All deliverables verified."},
        )
        self.assertEqual(res_complete_1.status_code, 200, res_complete_1.get_data(as_text=True))

        # Assign -> Cancel (Task 2)
        res_assign_2 = self.client.post(
            f"/api/admin/applications/{app2_id}/assign",
            headers=self.officer_headers,
            json={"assignment_instructions": "Pending confirmation."},
        )
        self.assertEqual(res_assign_2.status_code, 200, res_assign_2.get_data(as_text=True))
        asg2_id = res_assign_2.get_json()["data"]["assignment_id"]

        res_cancel_2 = self.client.post(
            f"/api/admin/assignments/{asg2_id}/cancel",
            headers=self.officer_headers,
            json={"reason": "Client rescheduled timeline."},
        )
        self.assertEqual(res_cancel_2.status_code, 200, res_cancel_2.get_data(as_text=True))

        # Fetch agent 1 notifications via API
        res_list = self.client.get("/api/competency/notifications?limit=25", headers=headers1)
        self.assertEqual(res_list.status_code, 200, res_list.get_data(as_text=True))
        body = res_list.get_json()
        self.assertTrue(body["success"])
        notifs = body["data"]
        self.assertEqual(body["unread_count"], 6)
        self.assertEqual(len(notifs), 6)

        by_type_task = {(n["notification_type"], n["related_task_id"]): n for n in notifs}

        self.assertEqual(
            by_type_task[("APPLICATION_UNDER_REVIEW", task_complete_id)]["action_url"],
            "/dashboard?tab=applications",
        )
        self.assertEqual(
            by_type_task[("APPLICATION_SHORTLISTED", task_complete_id)]["action_url"],
            "/dashboard?tab=applications",
        )
        assigned_notif = by_type_task[("TASK_ASSIGNED", task_complete_id)]
        self.assertEqual(assigned_notif["user_id"], uid1)
        self.assertEqual(assigned_notif["related_assignment_id"], asg1_id)
        self.assertEqual(assigned_notif["action_url"], f"/assignments/{asg1_id}")
        self.assertFalse(assigned_notif["is_read"])

        completed_notif = by_type_task[("ASSIGNMENT_COMPLETED", task_complete_id)]
        self.assertEqual(completed_notif["action_url"], f"/assignments/{asg1_id}")

        cancelled_notif = by_type_task[("ASSIGNMENT_CANCELLED", task_cancel_id)]
        self.assertEqual(cancelled_notif["action_url"], f"/assignments/{asg2_id}")
        self.assertIn("Client rescheduled timeline.", cancelled_notif["message"])

        # Cross-user isolation: Agent 2 cannot see or mark Agent 1's notification read
        res_other_list = self.client.get("/api/competency/notifications", headers=headers2)
        self.assertEqual(res_other_list.status_code, 200)
        self.assertEqual(res_other_list.get_json()["unread_count"], 0)
        self.assertEqual(len(res_other_list.get_json()["data"]), 0)

        target_notif_id = assigned_notif["notification_id"]
        res_other_mark = self.client.post(
            f"/api/competency/notifications/{target_notif_id}/read",
            headers=headers2,
            json={},
        )
        self.assertEqual(res_other_mark.status_code, 404)

        # Agent 1 marks one notification read
        res_mark_one = self.client.post(
            f"/api/competency/notifications/{target_notif_id}/read",
            headers=headers1,
            json={},
        )
        self.assertEqual(res_mark_one.status_code, 200)
        self.assertEqual(res_mark_one.get_json()["data"]["unread_count"], 5)

        # Unread-only filter returns 5 unread items
        res_unread = self.client.get("/api/competency/notifications?unread_only=true", headers=headers1)
        self.assertEqual(res_unread.status_code, 200)
        self.assertEqual(len(res_unread.get_json()["data"]), 5)
        self.assertEqual(res_unread.get_json()["unread_count"], 5)

        # Agent 1 marks all remaining notifications read
        res_mark_all = self.client.post("/api/competency/notifications/read-all", headers=headers1, json={})
        self.assertEqual(res_mark_all.status_code, 200)
        self.assertEqual(res_mark_all.get_json()["data"]["marked_count"], 5)
        self.assertEqual(res_mark_all.get_json()["data"]["unread_count"], 0)

        res_after_all = self.client.get("/api/competency/notifications?unread_only=true", headers=headers1)
        self.assertEqual(res_after_all.get_json()["unread_count"], 0)
        self.assertEqual(len(res_after_all.get_json()["data"]), 0)

    def test_2_existing_assignment_1_intact_with_backfilled_notification(self):
        conn = db.get_mysql_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT tas.assignment_id, tas.assignment_status, a.user_id
                    FROM task_assignments tas
                    JOIN agents a ON tas.agent_id = a.agent_id
                    WHERE tas.assignment_id = 1
                    """
                )
                asg1 = cur.fetchone()
                if not asg1:
                    self.skipTest("Seed assignment_id=1 not present.")
                self.assertEqual(asg1["assignment_status"], "ASSIGNED")

                cur.execute(
                    """
                    SELECT notification_id, notification_type, action_url
                    FROM notifications
                    WHERE user_id = %s
                      AND related_assignment_id = 1
                      AND notification_type = 'TASK_ASSIGNED'
                    """,
                    (asg1["user_id"],),
                )
                notif = cur.fetchone()
                self.assertIsNotNone(notif)
                self.assertEqual(notif["action_url"], "/assignments/1")
        finally:
            conn.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
