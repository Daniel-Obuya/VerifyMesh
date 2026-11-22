"""
VerifyMesh — Task Lifecycle Correction, Position Tracking & Concurrency Tests
Verifies:
  1. DRAFT, ACTIVE, IN_PROGRESS, CANCELLED lifecycle (never COMPLETED on assignment)
  2. Multi-position staffing (0/3 -> 1/3 ACTIVE -> 2/3 ACTIVE -> 3/3 IN_PROGRESS)
  3. Capacity enforcement, duplicate assignment rejection, and concurrent assignment locking
  4. Agent withdrawal and Workforce Officer unassignment reopening IN_PROGRESS -> ACTIVE
  5. No task_submissions / deliverable management tables exist
"""

import threading
import unittest
from werkzeug.security import generate_password_hash
from backend.app import create_app
from backend.auth_routes import generate_auth_token
from backend.session_manager import create_session
import backend.db as db


class TestTaskLifecycleAndStaffing(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = create_app()
        cls.client = cls.app.test_client()
        cls.officer_id = 2  # Robert Otieno (WORKFORCE_OFFICER)

    def setUp(self):
        self.task_id = None
        self.temp_user_ids = []
        self.temp_agent_ids = []
        self.temp_app_ids = []

        conn = db.get_mysql_connection()
        if not conn:
            self.skipTest("MySQL unavailable")
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT category_id FROM categories LIMIT 1")
                cat = cur.fetchone()
                if not cat:
                    self.skipTest("No categories available")

                cur.execute(
                    """
                    INSERT INTO tasks (category_id, task_name, description, status, positions_count)
                    VALUES (%s, 'Lifecycle 3-Slot Test Task', 'Coordinate field outreach outside VerifyMesh', 'ACTIVE', 3)
                    """,
                    (cat["category_id"],),
                )
                self.task_id = cur.lastrowid

                cur.execute(
                    """
                    INSERT INTO task_requirements (task_id, minimum_competency, minimum_experience_months, exam_required)
                    VALUES (%s, 'ELIGIBLE', 0, 0)
                    """,
                    (self.task_id,),
                )

                # Create 4 eligible test agents + applications
                for idx in range(4):
                    email = f"lifecycle_agent_{self.task_id}_{idx}@verifymesh.io"
                    cur.execute(
                        """
                        INSERT INTO users (full_name, email, password_hash, role, is_active, email_verified)
                        VALUES (%s, %s, %s, 'AGENT', 1, 1)
                        """,
                        (f"Lifecycle Agent {idx}", email, generate_password_hash("Pass1234")),
                    )
                    uid = cur.lastrowid
                    self.temp_user_ids.append(uid)

                    cur.execute(
                        "INSERT INTO agents (user_id, experience_months, availability_status, status) VALUES (%s, 12, 'AVAILABLE', 'ACTIVE')",
                        (uid,),
                    )
                    aid = cur.lastrowid
                    self.temp_agent_ids.append(aid)

                    cur.execute(
                        "INSERT INTO task_applications (agent_id, task_id, status) VALUES (%s, %s, 'Application Submitted')",
                        (aid, self.task_id),
                    )
                    self.temp_app_ids.append(cur.lastrowid)

                conn.commit()
        finally:
            conn.close()

        sess = create_session(self.officer_id, "WORKFORCE_OFFICER", device_info="TestOfficer", ip_address="127.0.0.1")
        self.officer_session_id = sess["session_id"]
        self.officer_headers = {"Authorization": f"Bearer {generate_auth_token(self.officer_id, 'WORKFORCE_OFFICER', session_id=self.officer_session_id)}"}

    def tearDown(self):
        conn = db.get_mysql_connection()
        if conn:
            try:
                with conn.cursor() as cur:
                    if self.temp_app_ids:
                        ph = ",".join(["%s"] * len(self.temp_app_ids))
                        cur.execute(f"DELETE FROM audit_logs WHERE entity_type = 'task_applications' AND entity_id IN ({ph})", tuple(self.temp_app_ids))
                        cur.execute(f"DELETE FROM task_applications WHERE application_id IN ({ph})", tuple(self.temp_app_ids))
                    if self.task_id:
                        cur.execute("DELETE FROM task_requirements WHERE task_id = %s", (self.task_id,))
                        cur.execute("DELETE FROM tasks WHERE task_id = %s", (self.task_id,))
                    if self.temp_agent_ids:
                        ph = ",".join(["%s"] * len(self.temp_agent_ids))
                        cur.execute(f"DELETE FROM agents WHERE agent_id IN ({ph})", tuple(self.temp_agent_ids))
                    if self.temp_user_ids:
                        ph = ",".join(["%s"] * len(self.temp_user_ids))
                        cur.execute(f"DELETE FROM user_sessions WHERE user_id IN ({ph})", tuple(self.temp_user_ids))
                        cur.execute(f"DELETE FROM audit_logs WHERE user_id IN ({ph})", tuple(self.temp_user_ids))
                        cur.execute(f"DELETE FROM users WHERE user_id IN ({ph})", tuple(self.temp_user_ids))
                    if getattr(self, "officer_session_id", None):
                        cur.execute("DELETE FROM user_sessions WHERE session_id = %s", (self.officer_session_id,))
                    conn.commit()
            finally:
                conn.close()

    def test_01_no_deliverables_table_and_valid_statuses_only(self):
        conn = db.get_mysql_connection()
        with conn.cursor() as cur:
            cur.execute("SHOW TABLES LIKE 'task_submissions'")
            self.assertIsNone(cur.fetchone())
        conn.close()

        # Legacy COMPLETED / INACTIVE statuses must be rejected
        with self.assertRaises(ValueError):
            db.set_task_status(self.task_id, "COMPLETED", admin_user_id=self.officer_id)
        with self.assertRaises(ValueError):
            db.set_task_status(self.task_id, "INACTIVE", admin_user_id=self.officer_id)

    def test_02_three_position_staffing_and_in_progress_transition(self):
        # 1st assignment -> 1/3 Assigned, still ACTIVE
        r1 = self.client.post(f"/api/admin/applications/{self.temp_app_ids[0]}/assign", json={}, headers=self.officer_headers)
        self.assertEqual(r1.status_code, 200)
        d1 = r1.get_json()["data"]
        self.assertEqual(d1["task_status"], "ACTIVE")
        self.assertEqual(d1["assigned_count"], 1)
        self.assertEqual(d1["remaining_positions"], 2)

        # Duplicate assignment of same application blocked
        r_dup = self.client.post(f"/api/admin/applications/{self.temp_app_ids[0]}/assign", json={}, headers=self.officer_headers)
        self.assertEqual(r_dup.status_code, 400)

        # 2nd assignment -> 2/3 Assigned, still ACTIVE
        r2 = self.client.post(f"/api/admin/applications/{self.temp_app_ids[1]}/assign", json={}, headers=self.officer_headers)
        self.assertEqual(r2.status_code, 200)
        d2 = r2.get_json()["data"]
        self.assertEqual(d2["task_status"], "ACTIVE")
        self.assertEqual(d2["assigned_count"], 2)
        self.assertEqual(d2["remaining_positions"], 1)

        # 3rd assignment -> 3/3 Assigned, transitions to IN_PROGRESS (never COMPLETED)
        r3 = self.client.post(f"/api/admin/applications/{self.temp_app_ids[2]}/assign", json={}, headers=self.officer_headers)
        self.assertEqual(r3.status_code, 200)
        d3 = r3.get_json()["data"]
        self.assertEqual(d3["task_status"], "IN_PROGRESS")
        self.assertEqual(d3["assigned_count"], 3)
        self.assertEqual(d3["remaining_positions"], 0)

        # 4th assignment beyond capacity blocked
        r4 = self.client.post(f"/api/admin/applications/{self.temp_app_ids[3]}/assign", json={}, headers=self.officer_headers)
        self.assertEqual(r4.status_code, 400)

        # Workforce Officer task list reflects 3/3 Assigned & IN_PROGRESS
        admin_tasks = db.get_admin_tasks()
        t_row = next((t for t in admin_tasks if t["task_id"] == self.task_id), None)
        self.assertIsNotNone(t_row)
        self.assertEqual(t_row["status"], "IN_PROGRESS")
        self.assertEqual(t_row["staffing_status"], "3/3 Assigned")

        # Agent applications list reflects assignment confirmation & assigned_at
        agent_apps = db.get_agent_applications(self.temp_user_ids[0])
        self.assertEqual(agent_apps[0]["status"], "Assigned")
        self.assertIsNotNone(agent_apps[0]["assigned_at"])

    def test_03_unassign_and_agent_withdraw_reopen_task_to_active(self):
        for i in range(3):
            self.assertEqual(
                self.client.post(f"/api/admin/applications/{self.temp_app_ids[i]}/assign", json={}, headers=self.officer_headers).status_code,
                200,
            )

        # Officer unassigns agent 2 -> reopens IN_PROGRESS to ACTIVE (2/3 Assigned)
        r_unassign = self.client.post(
            f"/api/admin/applications/{self.temp_app_ids[2]}/unassign",
            json={"reason": "Reassigning slot"},
            headers=self.officer_headers,
        )
        self.assertEqual(r_unassign.status_code, 200)
        self.assertEqual(r_unassign.get_json()["data"]["task_status"], "ACTIVE")
        self.assertEqual(r_unassign.get_json()["data"]["assigned_count"], 2)

        # Agent 1 withdraws -> still ACTIVE (1/3 Assigned)
        a1_sess = create_session(self.temp_user_ids[1], "AGENT", device_info="AgentPhone", ip_address="127.0.0.1")
        a1_headers = {"Authorization": f"Bearer {generate_auth_token(self.temp_user_ids[1], 'AGENT', session_id=a1_sess['session_id'])}"}
        r_withdraw = self.client.post(f"/api/competency/applications/{self.temp_app_ids[1]}/withdraw", headers=a1_headers)
        self.assertEqual(r_withdraw.status_code, 200)
        self.assertEqual(r_withdraw.get_json()["data"]["assigned_count"], 1)
        self.assertEqual(r_withdraw.get_json()["data"]["task_status"], "ACTIVE")

    def test_04_concurrent_assignments_cannot_overfill_last_slot(self):
        # Fill 2 of 3 slots first
        for i in range(2):
            self.assertEqual(
                self.client.post(f"/api/admin/applications/{self.temp_app_ids[i]}/assign", json={}, headers=self.officer_headers).status_code,
                200,
            )

        # Race app 2 and app 3 concurrently for the single remaining slot
        outcomes = []
        barrier = threading.Barrier(2)

        def worker(app_id):
            barrier.wait()
            try:
                res = db.assign_task_application(app_id, admin_user_id=self.officer_id)
                outcomes.append(("OK", res))
            except ValueError as ve:
                outcomes.append(("ERR", str(ve)))

        t1 = threading.Thread(target=worker, args=(self.temp_app_ids[2],))
        t2 = threading.Thread(target=worker, args=(self.temp_app_ids[3],))
        t1.start()
        t2.start()
        t1.join()
        t2.join()

        ok_count = sum(1 for k, _ in outcomes if k == "OK")
        err_count = sum(1 for k, _ in outcomes if k == "ERR")
        self.assertEqual(ok_count, 1)
        self.assertEqual(err_count, 1)


if __name__ == "__main__":
    unittest.main()
