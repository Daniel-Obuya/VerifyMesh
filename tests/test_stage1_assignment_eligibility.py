"""
Stage 1 Integration & Verification Suite:
Task Assignment Workflow & Authoritative Server-Side Deterministic Eligibility Enforcement.

Strictly creates isolated temporary users/agents/tasks in setUp/setUpClass and cleans
them up in tearDown without mutating any live production/seed records (tasks #10, #276,
#277, #278, #1145, #1146, agent #1, or application #262).
"""

import json
import os
import sys
import unittest
import uuid

from werkzeug.security import generate_password_hash

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import backend.db as db
from backend.app import create_app
from backend.auth_routes import generate_auth_token


class TestStage1AssignmentAndEligibility(unittest.TestCase):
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
                cur.execute(
                    "SELECT user_id, role FROM users WHERE role IN ('PLATFORM_ADMIN', 'Platform Administrator') AND is_active = 1 ORDER BY user_id ASC LIMIT 1"
                )
                padmin = cur.fetchone()
                if not officer or not padmin:
                    raise unittest.SkipTest("Workforce Officer or Platform Admin user missing.")

                cls.officer_id = officer["user_id"]
                cls.officer_role = officer["role"]
                cls.padmin_id = padmin["user_id"]
                cls.padmin_role = padmin["role"]

                cur.execute("SELECT category_id FROM categories ORDER BY category_id ASC LIMIT 1")
                cls.category_id = cur.fetchone()["category_id"]

                cur.execute("SELECT certification_id, certification_name FROM certifications ORDER BY certification_id ASC LIMIT 2")
                certs = cur.fetchall()
                if len(certs) < 2:
                    raise unittest.SkipTest("Need at least 2 certifications in catalog.")
                cls.cert_1 = certs[0]
                cls.cert_2 = certs[1]

                cur.execute(
                    """
                    SELECT top.topic_id, top.topic_name
                    FROM assessment_topics top
                    WHERE top.status = 'ACTIVE'
                      AND EXISTS (SELECT 1 FROM exam_questions eq WHERE eq.topic_id = top.topic_id)
                    ORDER BY top.topic_id ASC
                    LIMIT 3
                    """
                )
                topics = cur.fetchall()
                if len(topics) < 3:
                    raise unittest.SkipTest("Need at least 3 active assessment topics with questions.")
                cls.topic_1 = topics[0]
                cls.topic_2 = topics[1]
                cls.topic_unrelated = topics[2]
        finally:
            conn.close()

        cls.officer_headers = {
            "Authorization": f"Bearer {generate_auth_token(cls.officer_id, cls.officer_role)}"
        }
        cls.padmin_headers = {
            "Authorization": f"Bearer {generate_auth_token(cls.padmin_id, cls.padmin_role)}"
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
                for aid in self.temp_agent_ids:
                    cur.execute("DELETE FROM task_assignments WHERE agent_id = %s", (aid,))
                    cur.execute("DELETE FROM eligibility_evaluations WHERE agent_id = %s", (aid,))
                    cur.execute("DELETE FROM stage2_inference_logs WHERE agent_id = %s", (aid,))
                    cur.execute("DELETE FROM task_applications WHERE agent_id = %s", (aid,))
                    cur.execute("DELETE FROM assessment_retake_requests WHERE agent_id = %s", (aid,))
                    cur.execute("DELETE FROM agent_topic_results WHERE agent_id = %s", (aid,))
                    cur.execute("DELETE FROM assessment_attempts WHERE agent_id = %s", (aid,))
                    cur.execute("DELETE FROM ml_predictions WHERE agent_id = %s", (aid,))
                    cur.execute("DELETE FROM exam_results WHERE agent_id = %s", (aid,))
                    cur.execute("DELETE FROM agent_certifications WHERE agent_id = %s", (aid,))
                    cur.execute("DELETE FROM agent_experience WHERE agent_id = %s", (aid,))
                    cur.execute("DELETE FROM agent_skills WHERE agent_id = %s", (aid,))
                    cur.execute("DELETE FROM agent_categories WHERE agent_id = %s", (aid,))
                for tid in self.created_task_ids:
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

    def _create_isolated_agent(self, name_prefix="Stage1 Agent", exp_months=0, status="ACTIVE"):
        uid_hex = uuid.uuid4().hex[:8]
        email = f"stage1_test_{uid_hex}@verifymesh.io"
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
                    VALUES (%s, 'Bachelor of Science', %s, 'AVAILABLE', %s)
                    """,
                    (uid, exp_months, status),
                )
                aid = cur.lastrowid
                conn.commit()
                self.temp_user_ids.append(uid)
                self.temp_agent_ids.append(aid)
                headers = {"Authorization": f"Bearer {generate_auth_token(uid, 'Agent')}"}
                return uid, aid, headers
        finally:
            conn.close()

    def _create_isolated_task(
        self,
        title="Stage 1 Assignment QA Task",
        positions_count=1,
        min_exp=6,
        cert_ids=None,
        topics_config=None,
    ):
        cert_ids = cert_ids if cert_ids is not None else [self.cert_1["certification_id"]]
        topics_config = topics_config if topics_config is not None else [
            {"topic_id": self.topic_1["topic_id"], "is_mandatory": True, "passing_score": 75.0},
            {"topic_id": self.topic_2["topic_id"], "is_mandatory": True, "passing_score": 75.0},
        ]
        payload = {
            "task_name": title,
            "employer_name": "VerifyMesh QA Org",
            "category_id": self.category_id,
            "role_purpose": "Verify end-to-end formal task assignment lifecycle.",
            "description": "Comprehensive operational specification for Stage 1 assignment verification tests.",
            "intended_outcome": "Accurate delivery of verified operational targets.",
            "responsibilities": [
                "Execute core customer retention workflows",
                "Maintain documented SLA logs",
            ],
            "deliverables_structured": [
                {
                    "description": "Weekly account health summary",
                    "target_quantity": 10,
                    "measurement_unit": "accounts",
                    "reporting_period": "Weekly",
                }
            ],
            "work_arrangement": "Remote",
            "location": "East Africa",
            "working_hours": "Mon-Fri 09:00-17:00 EAT",
            "expected_duration": "3 months",
            "start_date": "2027-02-01",
            "payment_type": "Fixed Budget",
            "currency": "KES",
            "fixed_budget": 85000,
            "payment_frequency": "Monthly",
            "payment_terms": "Net 15 upon milestone review",
            "positions_count": positions_count,
            "application_deadline": "2028-12-31",
            "minimum_experience_months": min_exp,
            "required_certification_ids": cert_ids,
            "exam_required": len(topics_config) > 0,
            "required_topics_config": topics_config,
            "status": "ACTIVE",
        }
        res = self.client.post("/api/admin/tasks", headers=self.officer_headers, json=payload)
        self.assertEqual(res.status_code, 201, res.get_data(as_text=True))
        tid = res.get_json()["data"]["task_id"]
        self.created_task_ids.append(tid)
        return tid

    def _grant_verified_experience(self, agent_id, start_date="2024-01-01", end_date="2025-06-30", status="VERIFIED"):
        conn = db.get_mysql_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO agent_experience (
                        agent_id, job_title, company, work_category, start_date, end_date, verification_status
                    ) VALUES (%s, 'Operations Specialist', 'QA Partner Ltd', 'Customer Service', %s, %s, %s)
                    """,
                    (agent_id, start_date, end_date, status),
                )
                conn.commit()
            db.calculate_agent_verified_experience(agent_id)
        finally:
            conn.close()

    def _grant_certification(self, agent_id, cert_id, status="VERIFIED"):
        conn = db.get_mysql_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO agent_certifications (
                        agent_id, certification_id, certificate_number, issuing_organization,
                        issue_date, expiry_date, status
                    ) VALUES (%s, %s, %s, 'QA Issuer', '2025-01-01', '2029-12-31', %s)
                    """,
                    (agent_id, cert_id, f"CERT-{uuid.uuid4().hex[:6]}", status),
                )
                conn.commit()
        finally:
            conn.close()

    def _record_topic_score(self, agent_id, user_id, topic_id, score, passed):
        conn = db.get_mysql_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO agent_topic_results (agent_id, topic_id, score, passed, completed_at)
                    VALUES (%s, %s, %s, %s, NOW())
                    """,
                    (agent_id, topic_id, score, 1 if passed else 0),
                )
                cur.execute(
                    """
                    INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, created_at)
                    VALUES (%s, 'ASSESSMENT_COMPLETED', 'agent_topic_results', %s, '{}', NOW())
                    """,
                    (user_id, cur.lastrowid),
                )
                conn.commit()
        finally:
            conn.close()

    def _insert_application(self, agent_id, task_id, status="Application Submitted"):
        conn = db.get_mysql_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO task_applications (agent_id, task_id, status, notes, applied_at)
                    VALUES (%s, %s, %s, 'Seeded stage1 application', NOW())
                    """,
                    (agent_id, task_id, status),
                )
                app_id = cur.lastrowid
                conn.commit()
                return app_id
        finally:
            conn.close()

    def test_01_eligible_agent_full_assignment_lifecycle(self):
        """Scenario A: Eligible agent apply -> shortlist -> formal assign -> view assignment -> complete."""
        uid, aid, ag_headers = self._create_isolated_agent("Eligible Agent")
        tid = self._create_isolated_task(title="Eligible Lifecycle Task", positions_count=1)

        self._grant_verified_experience(aid)
        self._grant_certification(aid, self.cert_1["certification_id"], "VERIFIED")
        self._record_topic_score(aid, uid, self.topic_1["topic_id"], 90.0, True)
        self._record_topic_score(aid, uid, self.topic_2["topic_id"], 85.0, True)

        # Apply
        r_apply = self.client.post(f"/api/competency/tasks/{tid}/apply", headers=ag_headers, json={"notes": "Ready to start"})
        self.assertEqual(r_apply.status_code, 201, r_apply.get_data(as_text=True))
        app_id = r_apply.get_json()["data"]["application_id"]

        # Shortlist first — must NOT create confirmed assignment
        r_short = self.client.post(
            f"/api/admin/applications/{app_id}/status",
            headers=self.officer_headers,
            json={"status": "Shortlisted", "notes": "Strong fit"},
        )
        self.assertEqual(r_short.status_code, 200)
        r_asg_before = self.client.get("/api/competency/assignments", headers=ag_headers)
        self.assertEqual(r_asg_before.status_code, 200)
        self.assertEqual(r_asg_before.get_json()["count"], 0)

        # Formal assign with instructions, start/end dates, and contact info
        r_assign = self.client.post(
            f"/api/admin/applications/{app_id}/assign",
            headers=self.officer_headers,
            json={
                "start_date": "2027-02-15",
                "end_date": "2027-05-15",
                "assignment_instructions": "Attend onboarding kickoff at 09:30 EAT and configure CRM workspace.",
                "contact_name": "Robert Otieno",
                "contact_email": "robert.otieno@verifymesh.io",
                "contact_phone": "+254700000111",
            },
        )
        self.assertEqual(r_assign.status_code, 200, r_assign.get_data(as_text=True))
        asg_data = r_assign.get_json()["data"]
        assignment_id = asg_data["assignment_id"]
        self.assertEqual(asg_data["assignment_status"], "ASSIGNED")
        self.assertEqual(asg_data["task_status"], "IN_PROGRESS")

        # Duplicate assignment must fail
        r_dup = self.client.post(f"/api/admin/applications/{app_id}/assign", headers=self.officer_headers, json={})
        self.assertEqual(r_dup.status_code, 400)

        # Agent retrieves /api/competency/assignments & detail (and zero ML fields)
        r_list = self.client.get("/api/competency/assignments", headers=ag_headers)
        self.assertEqual(r_list.status_code, 200)
        self.assertEqual(r_list.get_json()["active_count"], 1)
        row = r_list.get_json()["data"][0]
        self.assertEqual(row["assignment_id"], assignment_id)
        self.assertEqual(row["assignment_status"], "ASSIGNED")
        self.assertEqual(row["employer_name"], "VerifyMesh QA Org")
        self.assertEqual(row["start_date"], "2027-02-15")
        self.assertEqual(row["end_date"], "2027-05-15")
        self.assertIn("CRM workspace", row["assignment_instructions"])
        self.assertEqual(row["contact"]["phone"], "+254700000111")
        for forbidden in ("suitability_score", "suitability_percent", "advisory_tier", "confidence", "predicted_competency"):
            self.assertNotIn(forbidden, row)

        r_det = self.client.get(f"/api/competency/assignments/{assignment_id}", headers=ag_headers)
        self.assertEqual(r_det.status_code, 200)
        det = r_det.get_json()["data"]
        self.assertEqual(det["original_task_specification"]["task_name"], "Eligible Lifecycle Task")
        self.assertTrue(det["eligibility_snapshot"]["all_mandatory_requirements_verified"])
        self.assertEqual(len(det["responsibilities"]), 2)

        # Officer completes assignment -> status becomes COMPLETED
        r_comp = self.client.post(
            f"/api/admin/assignments/{assignment_id}/complete",
            headers=self.officer_headers,
            json={"completion_notes": "All deliverables signed off."},
        )
        self.assertEqual(r_comp.status_code, 200, r_comp.get_data(as_text=True))
        self.assertEqual(r_comp.get_json()["data"]["assignment_status"], "COMPLETED")

        r_det_after = self.client.get(f"/api/competency/assignments/{assignment_id}", headers=ag_headers)
        self.assertEqual(r_det_after.get_json()["data"]["assignment_status"], "COMPLETED")
        self.assertEqual(r_det_after.get_json()["data"]["completion_notes"], "All deliverables signed off.")

    def test_02_ineligible_assignments_blocked_strictly_server_side(self):
        """Scenario B: Backend blocks assignment if ANY mandatory requirement is unmet (even with override_reason)."""
        # Case 1: Agent passed an UNRELATED topic and 0/2 of task's required topics (tasks.exam_id=NULL too)
        uid1, aid1, _ = self._create_isolated_agent("Zero Of Two")
        tid = self._create_isolated_task(title="Strict Multi-Gate Task", positions_count=2)
        self._grant_verified_experience(aid1)
        self._grant_certification(aid1, self.cert_1["certification_id"], "VERIFIED")
        self._record_topic_score(aid1, uid1, self.topic_unrelated["topic_id"], 95.0, True)
        app1 = self._insert_application(aid1, tid, "Shortlisted")

        r1 = self.client.post(
            f"/api/admin/applications/{app1}/assign",
            headers=self.officer_headers,
            json={"override_reason": "Trying to bypass Stage 1"},
        )
        self.assertEqual(r1.status_code, 400)
        b1 = r1.get_json()
        self.assertGreaterEqual(len(b1.get("unmet_requirements", [])), 2)

        # Case 2: Failed 1 of 2 mandatory topics (score 40% < 75%)
        self._record_topic_score(aid1, uid1, self.topic_1["topic_id"], 90.0, True)
        self._record_topic_score(aid1, uid1, self.topic_2["topic_id"], 40.0, False)
        r2 = self.client.post(f"/api/admin/applications/{app1}/assign", headers=self.officer_headers, json={})
        self.assertEqual(r2.status_code, 400)
        self.assertTrue(any("failed" in msg.lower() for msg in r2.get_json().get("unmet_requirements", [])))

        # Case 3: Missing secondary mandatory certification in task_certifications
        uid2, aid2, _ = self._create_isolated_agent("Missing Second Cert")
        tid_multi_cert = self._create_isolated_task(
            title="Multi Cert Task",
            cert_ids=[self.cert_1["certification_id"], self.cert_2["certification_id"]],
            topics_config=[],
        )
        self._grant_verified_experience(aid2)
        self._grant_certification(aid2, self.cert_1["certification_id"], "VERIFIED")
        self._grant_certification(aid2, self.cert_2["certification_id"], "PENDING")
        app2 = self._insert_application(aid2, tid_multi_cert, "Application Submitted")
        r3 = self.client.post(f"/api/admin/applications/{app2}/assign", headers=self.officer_headers, json={})
        self.assertEqual(r3.status_code, 400)
        self.assertTrue(any("pending verification" in msg.lower() for msg in r3.get_json().get("unmet_requirements", [])))

        # Case 4: Unverified (PENDING) work experience does not satisfy min_exp
        uid3, aid3, _ = self._create_isolated_agent("Pending Exp Agent")
        self._grant_verified_experience(aid3, status="PENDING")
        self._grant_certification(aid3, self.cert_1["certification_id"], "VERIFIED")
        self._record_topic_score(aid3, uid3, self.topic_1["topic_id"], 95.0, True)
        self._record_topic_score(aid3, uid3, self.topic_2["topic_id"], 95.0, True)
        app3 = self._insert_application(aid3, tid, "Application Submitted")
        r4 = self.client.post(f"/api/admin/applications/{app3}/assign", headers=self.officer_headers, json={})
        self.assertEqual(r4.status_code, 400)
        self.assertTrue(any("experience" in msg.lower() for msg in r4.get_json().get("unmet_requirements", [])))

        # Case 5: Post-application assessment reset invalidates eligibility before assignment
        uid4, aid4, ag4_headers = self._create_isolated_agent("Reset After Apply")
        self._grant_verified_experience(aid4, status="VERIFIED")
        self._grant_certification(aid4, self.cert_1["certification_id"], "VERIFIED")
        self._record_topic_score(aid4, uid4, self.topic_1["topic_id"], 90.0, True)
        self._record_topic_score(aid4, uid4, self.topic_2["topic_id"], 90.0, True)
        r_ap4 = self.client.post(f"/api/competency/tasks/{tid}/apply", headers=ag4_headers, json={})
        self.assertEqual(r_ap4.status_code, 201)
        app4 = r_ap4.get_json()["data"]["application_id"]
        db.reset_agent_assessment(uid4)
        r5 = self.client.post(f"/api/admin/applications/{app4}/assign", headers=self.officer_headers, json={})
        self.assertEqual(r5.status_code, 400)

        # Ensure zero task_assignments rows were created for any failed attempt
        conn = db.get_mysql_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT COUNT(*) AS cnt FROM task_assignments WHERE task_id IN (%s, %s)", (tid, tid_multi_cert))
                self.assertEqual(int(cur.fetchone()["cnt"]), 0)
        finally:
            conn.close()

    def test_03_multi_applicant_cancellation_reopen_and_authorization(self):
        """Scenarios C & D + RBAC: Only selected agent assigned, cancel reopens slot, strict ownership/RBAC."""
        uid_a, aid_a, headers_a = self._create_isolated_agent("Candidate A")
        uid_b, aid_b, headers_b = self._create_isolated_agent("Candidate B")
        tid = self._create_isolated_task(title="Multi Applicant Single Slot", positions_count=1, cert_ids=[], topics_config=[])

        for aid in (aid_a, aid_b):
            self._grant_verified_experience(aid)

        ra = self.client.post(f"/api/competency/tasks/{tid}/apply", headers=headers_a, json={})
        rb = self.client.post(f"/api/competency/tasks/{tid}/apply", headers=headers_b, json={})
        self.assertEqual(ra.status_code, 201)
        self.assertEqual(rb.status_code, 201)
        app_a = ra.get_json()["data"]["application_id"]
        app_b = rb.get_json()["data"]["application_id"]

        # Shortlist B
        self.assertEqual(
            self.client.post(f"/api/admin/applications/{app_b}/status", headers=self.officer_headers, json={"status": "Shortlisted"}).status_code,
            200,
        )

        # Assign A
        r_asg_a = self.client.post(f"/api/admin/applications/{app_a}/assign", headers=self.officer_headers, json={})
        self.assertEqual(r_asg_a.status_code, 200)
        asg_id_a = r_asg_a.get_json()["data"]["assignment_id"]
        self.assertEqual(r_asg_a.get_json()["data"]["task_status"], "IN_PROGRESS")

        # Cannot assign B while slot filled
        r_asg_b_full = self.client.post(f"/api/admin/applications/{app_b}/assign", headers=self.officer_headers, json={})
        self.assertEqual(r_asg_b_full.status_code, 400)

        # Agent B retains Shortlisted status and has 0 assignments
        r_apps_b = self.client.get("/api/competency/applications", headers=headers_b).get_json()["data"]
        self.assertEqual(r_apps_b[0]["status"], "Shortlisted")
        self.assertEqual(self.client.get("/api/competency/assignments", headers=headers_b).get_json()["count"], 0)

        # RBAC & ownership isolation
        self.assertEqual(self.client.get(f"/api/competency/assignments/{asg_id_a}", headers=headers_b).status_code, 403)
        self.assertEqual(self.client.get("/api/competency/assignments", headers=self.officer_headers).status_code, 403)
        self.assertEqual(self.client.post(f"/api/admin/assignments/{asg_id_a}/complete", headers=headers_a, json={}).status_code, 403)

        # Officer cancels A's assignment -> task reopens to ACTIVE, A reverts to Shortlisted
        r_cancel = self.client.post(
            f"/api/admin/assignments/{asg_id_a}/cancel",
            headers=self.officer_headers,
            json={"reason": "Reallocating slot to another shortlisted agent"},
        )
        self.assertEqual(r_cancel.status_code, 200)
        self.assertEqual(r_cancel.get_json()["data"]["assignment_status"], "CANCELLED")
        self.assertEqual(r_cancel.get_json()["data"]["task_status"], "ACTIVE")

        # Now B can be assigned
        r_asg_b = self.client.post(f"/api/admin/applications/{app_b}/assign", headers=self.officer_headers, json={})
        self.assertEqual(r_asg_b.status_code, 200)

    def test_04_existing_live_data_integrity(self):
        """Scenario E: Existing 6 live tasks and backfilled application #262 remain intact."""
        conn = db.get_mysql_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT task_id, status FROM tasks WHERE task_id IN (10, 276, 277, 278, 1145, 1146)")
                rows = {r["task_id"]: r["status"] for r in cur.fetchall()}
                for tid in (10, 276, 277, 278):
                    self.assertIn(tid, rows)

                cur.execute("SELECT application_id, status, task_id, agent_id FROM task_applications WHERE application_id = 262")
                app262 = cur.fetchone()
                self.assertIsNotNone(app262)
                self.assertEqual(app262["status"], "Assigned")

                cur.execute(
                    "SELECT COUNT(*) AS cnt FROM task_assignments WHERE application_id = 262 AND assignment_status = 'ASSIGNED'"
                )
                self.assertEqual(int(cur.fetchone()["cnt"]), 1)
        finally:
            conn.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
