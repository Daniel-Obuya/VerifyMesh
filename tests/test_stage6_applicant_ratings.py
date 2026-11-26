"""
Stage 6 Integration & Verification Suite:
Streamlined Review Applicants Backend Data, Past Tasks Track Record,
and Assignment Performance Ratings.

Strictly creates isolated temporary records in setUp and cleans them up in
tearDown without mutating any live production/seed records.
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


class TestStage6ApplicantRatings(unittest.TestCase):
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

    def _create_isolated_agent(self, name_prefix="Stage6 Agent"):
        uid_hex = uuid.uuid4().hex[:8]
        email = f"stage6_rating_{uid_hex}@verifymesh.io"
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
                    VALUES (%s, 'Bachelor of Science', 18, 'AVAILABLE', 'ACTIVE')
                    """,
                    (uid,),
                )
                aid = cur.lastrowid
                cur.execute(
                    """
                    INSERT INTO agent_experience (
                        agent_id, job_title, company, work_category, start_date, end_date, verification_status
                    ) VALUES (%s, 'Support Specialist', 'QA Partner Ltd', 'Customer Service', '2024-01-01', '2025-07-01', 'VERIFIED')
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

    def _create_isolated_task(self, title):
        payload = {
            "task_name": title,
            "employer_name": "VerifyMesh QA Org",
            "category_id": self.category_id,
            "role_purpose": "Verify past task tracking and performance ratings.",
            "description": "Isolated test task specification for Stage 6 past tasks and ratings verification.",
            "work_arrangement": "Remote",
            "payment_type": "Fixed Budget",
            "currency": "KES",
            "fixed_budget": 40000,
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

    def test_1_complete_with_rating_updates_past_tasks_and_validates_bounds(self):
        _uid, _aid, headers = self._create_isolated_agent()
        task1_id = self._create_isolated_task("Stage 6 First Completed Task")
        task2_id = self._create_isolated_task("Stage 6 Second Review Task")

        # Apply, assign, and complete Task 1 with validated performance rating
        r_app1 = self.client.post(f"/api/competency/tasks/{task1_id}/apply", headers=headers, json={})
        self.assertEqual(r_app1.status_code, 201, r_app1.get_data(as_text=True))
        app1_id = r_app1.get_json()["data"]["application_id"]

        r_asg1 = self.client.post(
            f"/api/admin/applications/{app1_id}/assign",
            headers=self.officer_headers,
            json={"assignment_instructions": "Deliver weekly reports."},
        )
        self.assertEqual(r_asg1.status_code, 200, r_asg1.get_data(as_text=True))
        asg1_id = r_asg1.get_json()["data"]["assignment_id"]

        # Reject invalid performance ratings
        for invalid_rating in (0.5, 5.5, "not-a-number"):
            r_bad = self.client.post(
                f"/api/admin/assignments/{asg1_id}/complete",
                headers=self.officer_headers,
                json={"completion_notes": "Invalid test", "performance_rating": invalid_rating},
            )
            self.assertEqual(r_bad.status_code, 400, f"Expected 400 for {invalid_rating}")

        # Complete with valid 4.8 rating
        r_comp = self.client.post(
            f"/api/admin/assignments/{asg1_id}/complete",
            headers=self.officer_headers,
            json={
                "completion_notes": "Reliable SLA tracking and thorough summaries.",
                "performance_rating": 4.8,
            },
        )
        self.assertEqual(r_comp.status_code, 200, r_comp.get_data(as_text=True))
        self.assertEqual(r_comp.get_json()["data"]["performance_rating"], 4.8)

        # Agent notification includes rating
        r_notifs = self.client.get("/api/competency/notifications", headers=headers)
        self.assertEqual(r_notifs.status_code, 200)
        comp_notif = next(
            n for n in r_notifs.get_json()["data"] if n["notification_type"] == "ASSIGNMENT_COMPLETED"
        )
        self.assertIn("4.8/5.0", comp_notif["message"])

        # Agent applies to Task 2 -> Workforce Officer sees Task 1 in Past Tasks & Rating!
        r_app2 = self.client.post(f"/api/competency/tasks/{task2_id}/apply", headers=headers, json={})
        self.assertEqual(r_app2.status_code, 201)

        r_list2 = self.client.get(f"/api/admin/tasks/{task2_id}/applications", headers=self.officer_headers)
        self.assertEqual(r_list2.status_code, 200, r_list2.get_data(as_text=True))
        apps2 = r_list2.get_json()["data"]
        self.assertEqual(len(apps2), 1)
        cand = apps2[0]
        self.assertEqual(cand["past_tasks_count"], 1)
        self.assertEqual(cand["rated_tasks_count"], 1)
        self.assertEqual(cand["average_rating"], 4.8)
        self.assertEqual(cand["active_assignments_count"], 0)
        self.assertEqual(len(cand["past_tasks"]), 1)
        self.assertEqual(cand["past_tasks"][0]["task_name"], "Stage 6 First Completed Task")
        self.assertEqual(cand["past_tasks"][0]["performance_rating"], 4.8)
        self.assertEqual(
            cand["past_tasks"][0]["completion_notes"],
            "Reliable SLA tracking and thorough summaries.",
        )

    def test_2_seeded_historical_tasks_do_not_leak_to_available_tasks(self):
        # Verify Agent #1's historical completed tasks from Migration 024 do not appear in Available Tasks
        agent1_token = generate_auth_token(1, "Agent")
        res_avail = self.client.get(
            "/api/competency/tasks",
            headers={"Authorization": f"Bearer {agent1_token}"},
        )
        self.assertEqual(res_avail.status_code, 200)
        avail_names = {t["task_name"] for t in res_avail.get_json()["tasks"]}
        self.assertNotIn("Customer Success Associate", avail_names)
        self.assertNotIn("Support Desk Agent", avail_names)

        # Verify Agent #1 appears on Task #278 applicant review with real past tasks, rating & verified snapshot qualifications
        res_278 = self.client.get("/api/admin/tasks/278/applications", headers=self.officer_headers)
        self.assertEqual(res_278.status_code, 200)
        app262 = next(a for a in res_278.get_json()["data"] if a["application_id"] == 262)
        self.assertTrue(app262["meets_prerequisites"])
        self.assertEqual(app262["unmet_requirements"], [])
        self.assertIsNotNone(app262["suitability_percent"])
        req_evals = {t["topic_name"]: t for t in app262["topic_evaluations"] if t["state"] != "NOT_REQUIRED"}
        self.assertTrue(req_evals["Customer Communication"]["passed"])
        self.assertEqual(req_evals["Customer Communication"]["score"], 100.0)
        self.assertTrue(req_evals["Customer Relationship Management"]["passed"])
        self.assertEqual(req_evals["Customer Relationship Management"]["score"], 80.0)
        self.assertGreaterEqual(app262["past_tasks_count"], 2)
        self.assertIsNotNone(app262["average_rating"])
        self.assertGreaterEqual(app262["average_rating"], 4.5)

    def test_3_admin_all_assignments_endpoint_and_status_filters(self):
        # Verify GET /api/admin/assignments lists both active and completed assignments across tasks
        res_all = self.client.get("/api/admin/assignments", headers=self.officer_headers)
        self.assertEqual(res_all.status_code, 200, res_all.get_data(as_text=True))
        body = res_all.get_json()
        self.assertTrue(body["success"])
        self.assertGreaterEqual(body["active_count"], 1)
        self.assertGreaterEqual(body["completed_count"], 3)

        all_rows = body["data"]
        asg1 = next(a for a in all_rows if a["assignment_id"] == 1)
        self.assertEqual(asg1["assignment_status"], "ASSIGNED")
        self.assertEqual(asg1["assignment_reference"], "VM-ASG-0001")
        self.assertTrue(asg1.get("payout"))

        # Status filter ASSIGNED
        res_active = self.client.get("/api/admin/assignments?status=ASSIGNED", headers=self.officer_headers)
        self.assertEqual(res_active.status_code, 200)
        for row in res_active.get_json()["data"]:
            self.assertEqual(row["assignment_status"], "ASSIGNED")

        # Status filter COMPLETED
        res_comp = self.client.get("/api/admin/assignments?status=COMPLETED", headers=self.officer_headers)
        self.assertEqual(res_comp.status_code, 200)
        comp_rows = res_comp.get_json()["data"]
        self.assertGreaterEqual(len(comp_rows), 3)
        for row in comp_rows:
            self.assertEqual(row["assignment_status"], "COMPLETED")
            self.assertIsNotNone(row["performance_rating"])

        # RBAC: Agents must be blocked
        agent1_token = generate_auth_token(1, "Agent")
        res_forbidden = self.client.get(
            "/api/admin/assignments",
            headers={"Authorization": f"Bearer {agent1_token}"},
        )
        self.assertEqual(res_forbidden.status_code, 403)

    def test_4_admin_agents_directory_and_agent_profile_dossier(self):
        res_dir = self.client.get("/api/admin/agents", headers=self.officer_headers)
        self.assertEqual(res_dir.status_code, 200, res_dir.get_data(as_text=True))
        agents = res_dir.get_json()["data"]
        agent1 = next(a for a in agents if a["agent_id"] == 1)
        self.assertGreaterEqual(agent1["past_tasks_count"], 2)
        self.assertIsNotNone(agent1["average_rating"])
        self.assertGreaterEqual(agent1["active_assignments_count"], 1)
        self.assertIn("passed_topics_count", agent1)

        res_prof = self.client.get("/api/admin/agents/1/profile", headers=self.officer_headers)
        self.assertEqual(res_prof.status_code, 200, res_prof.get_data(as_text=True))
        dossier = res_prof.get_json()["data"]
        self.assertGreaterEqual(len(dossier["experiences"]), 1)
        self.assertGreaterEqual(len(dossier["certifications"]), 1)
        self.assertNotIn("verification_token", dossier["experiences"][0])
        self.assertIsInstance(dossier["topic_assessments"], list)
        self.assertGreaterEqual(len(dossier["past_tasks"]), 2)
        self.assertGreaterEqual(len(dossier["active_assignments"]), 1)
        self.assertIn("readiness_score", dossier)
        self.assertGreater(dossier["verified_experience"]["total_verified_months"], 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
