"""
Stage 5 End-to-End Integration & QA Test Suite — Complete VerifyMesh Task Specification Workflow

Covers all 17 workflow requirements and edge cases against live MySQL + Flask routes:
1.  Workforce Officer creates a task with full structured specification.
2.  Database persistence across tasks, task_requirements, task_certifications,
    task_assessment_topics (including custom passing_score), and task_skills.
3.  Workforce Officer edits the task via PUT /api/admin/tasks/<id>.
4.  Previously saved values load cleanly and partial/full edits preserve data.
5.  Agent discovers task on GET /api/competency/tasks and opens GET /api/competency/tasks/<id>.
6.  Agent sees complete description, role purpose, intended outcome, stakeholders, responsibilities.
7.  Agent sees structured deliverables and optional measurable targets.
8.  Agent sees mandatory/preferred skills, tools/resources, work arrangement, schedule, start date.
9.  Agent sees accurate compensation, payment terms/frequency, and position availability.
10. Agent sees personalized certification, experience, and assessment topic statuses
    (Not Started, In Progress, Failed, Passed, Pending Verification, Verified, Rejected, Missing/Insufficient).
11. Failed assessment attempts and scores are accurately represented with per-task passing threshold.
12. Assessment retake request & approval + retake attempt execution work end-to-end.
13. Deterministic eligibility updates immediately when requirements are satisfied.
14. Backend blocks applications from ineligible Agents (missing/pending/rejected/failed).
15. Eligible Agents apply successfully and duplicate applications are blocked.
16. Existing live tasks (#10, #276, #277, #278) and application #262 remain intact.
17. Platform Administrator, Workforce Officer, and Agent permissions (RBAC) remain enforced.
Plus edge cases: API validation errors, long task descriptions, optional fields omitted, and incomplete tasks.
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


class TestStage5EndToEndTaskWorkflow(unittest.TestCase):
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
                    raise unittest.SkipTest("Required Workforce Officer or Platform Admin user missing.")
                cls.officer_id = officer["user_id"]
                cls.officer_role = officer["role"]
                cls.padmin_id = padmin["user_id"]
                cls.padmin_role = padmin["role"]

                # Resolve valid catalogue entities dynamically
                cur.execute("SELECT category_id FROM categories ORDER BY category_id ASC LIMIT 1")
                cls.category_id = cur.fetchone()["category_id"]
                cur.execute("SELECT certification_id FROM certifications ORDER BY certification_id ASC LIMIT 1")
                cls.cert_id = cur.fetchone()["certification_id"]
                cur.execute(
                    """
                    SELECT top.topic_id
                    FROM assessment_topics top
                    WHERE top.status = 'ACTIVE'
                      AND EXISTS (SELECT 1 FROM exam_questions eq WHERE eq.topic_id = top.topic_id)
                    ORDER BY top.topic_id ASC
                    LIMIT 1
                    """
                )
                cls.topic_id = cur.fetchone()["topic_id"]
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
        self.temp_retake_ids = []

    def tearDown(self):
        conn = db.get_mysql_connection()
        if not conn:
            return
        try:
            with conn.cursor() as cur:
                for rid in self.temp_retake_ids:
                    cur.execute("DELETE FROM assessment_retake_requests WHERE request_id = %s", (rid,))
                for aid in self.temp_agent_ids:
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

    def _create_isolated_agent(self):
        uid_hex = uuid.uuid4().hex[:8]
        email = f"stage5_e2e_{uid_hex}@verifymesh.io"
        conn = db.get_mysql_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO users (full_name, email, password_hash, role, is_active, email_verified)
                    VALUES (%s, %s, %s, 'AGENT', 1, 1)
                    """,
                    (f"Stage5 Test Agent {uid_hex}", email, generate_password_hash("Pass1234")),
                )
                uid = cur.lastrowid
                self.temp_user_ids.append(uid)
                cur.execute(
                    """
                    INSERT INTO agents (user_id, education, experience_months, availability_status, status)
                    VALUES (%s, 'Bachelor of Science', 0, 'AVAILABLE', 'ACTIVE')
                    """,
                    (uid,),
                )
                aid = cur.lastrowid
                self.temp_agent_ids.append(aid)
                conn.commit()
                return uid, aid, {"Authorization": f"Bearer {generate_auth_token(uid, 'AGENT')}"}
        finally:
            conn.close()

    def _build_answers_for_attempt(self, attempt_id, topic_id, want_pass=True):
        conn = db.get_mysql_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT question_snapshot_json FROM assessment_attempts WHERE attempt_id = %s",
                    (attempt_id,),
                )
                snap_raw = cur.fetchone()["question_snapshot_json"]
                snap = json.loads(snap_raw) if isinstance(snap_raw, str) else snap_raw
                cur.execute(
                    "SELECT question_id, correct_answer FROM exam_questions WHERE topic_id = %s",
                    (topic_id,),
                )
                correct_map = {
                    r["question_id"]: r["correct_answer"].strip().upper()
                    for r in cur.fetchall()
                }
                answers = {}
                for q in snap.get("questions", []):
                    qid_int = q["question_id"]
                    correct_orig = correct_map[qid_int]
                    disp_map = q.get("display_to_original", {})
                    if disp_map:
                        if want_pass:
                            chosen = next(
                                (dl for dl, ol in disp_map.items() if ol == correct_orig),
                                "A",
                            )
                        else:
                            chosen = next(
                                (dl for dl, ol in disp_map.items() if ol != correct_orig),
                                "B",
                            )
                    else:
                        chosen = (
                            correct_orig
                            if want_pass
                            else ("B" if correct_orig != "B" else "A")
                        )
                    answers[str(qid_int)] = chosen
                return answers
        finally:
            conn.close()

    def test_01_workforce_officer_create_persist_and_edit_task(self):
        """Scenarios 1-4: Workforce Officer creates full spec, DB persists, Edit hydrates & updates."""
        payload = {
            "task_name": "Stage 5 Full Spec Account Executive",
            "employer_name": "VerifyMesh Partner Network",
            "category_id": self.category_id,
            "role_purpose": "Own enterprise outbound discovery and qualification.",
            "description": "Manage consultative sales workflows, product demonstrations, and structured pipeline tracking for prospective VerifyMesh partners.",
            "intended_outcome": "Deliver predictable qualified enterprise onboarding velocity.",
            "target_stakeholders": "Operations Directors & HR Compliance Leads",
            "responsibilities": [
                "Qualify inbound enterprise leads",
                "Run tailored platform product demonstrations",
            ],
            "deliverables_structured": [
                {
                    "description": "Qualify inbound business leads",
                    "target_quantity": 25,
                    "measurement_unit": "leads",
                    "reporting_period": "Weekly",
                    "notes": "Logged in CRM pipeline",
                },
                {
                    "description": "Deliver weekly executive pipeline summary",
                },
            ],
            "skills_specification": {
                "mandatory": ["Consultative Selling", "CRM Management"],
                "preferred": ["Executive Presentations"],
            },
            "tools_and_resources": ["VerifyMesh CRM", "Video Conferencing Suite"],
            "work_arrangement": "Hybrid",
            "location": "Nairobi Regional Hub",
            "working_hours": "Mon-Fri, 08:30-17:00 EAT",
            "expected_duration": "6 months",
            "start_date": "2027-02-01",
            "work_conditions": "Quiet workspace and stable broadband required.",
            "payment_type": "Daily",
            "currency": "KES",
            "compensation_amount": 4800,
            "payment_frequency": "Bi-weekly",
            "payment_terms": "Net 14 after weekly verification",
            "positions_count": 3,
            "application_deadline": "2027-12-31",
            "minimum_experience_months": 6,
            "required_certification_ids": [self.cert_id],
            "exam_required": True,
            "required_topics_config": [
                {"topic_id": self.topic_id, "is_mandatory": True, "passing_score": 80}
            ],
            "status": "ACTIVE",
        }

        r_create = self.client.post("/api/admin/tasks", headers=self.officer_headers, json=payload)
        self.assertEqual(r_create.status_code, 201, r_create.get_data(as_text=True))
        tid = r_create.get_json()["data"]["task_id"]
        self.created_task_ids.append(tid)

        # Direct DB check
        conn = db.get_mysql_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT * FROM tasks WHERE task_id = %s", (tid,))
                db_row = cur.fetchone()
                self.assertIsNotNone(db_row)
                self.assertEqual(db_row["employer_name"], "VerifyMesh Partner Network")
                self.assertEqual(db_row["payment_type"], "Daily")
                self.assertEqual(float(db_row["compensation_amount"]), 4800.0)
                cur.execute(
                    "SELECT passing_score FROM task_assessment_topics WHERE task_id = %s AND topic_id = %s",
                    (tid, self.topic_id),
                )
                tat = cur.fetchone()
                self.assertEqual(float(tat["passing_score"]), 80.0)
        finally:
            conn.close()

        # Retrieve for Edit Task page hydration
        r_get = self.client.get(f"/api/admin/tasks/{tid}", headers=self.officer_headers)
        self.assertEqual(r_get.status_code, 200)
        loaded = r_get.get_json()["data"]
        self.assertEqual(loaded["payout"], "KES 4,800 / day")
        self.assertEqual(loaded["start_date"], "2027-02-01")
        self.assertEqual(loaded["responsibilities"], payload["responsibilities"])
        self.assertEqual(loaded["tools_and_resources"], payload["tools_and_resources"])
        self.assertEqual(loaded["skills_specification"]["preferred"], ["Executive Presentations"])

        # Edit task (update compensation and add responsibility while keeping remaining fields)
        edit_payload = dict(payload)
        edit_payload["responsibilities"] = payload["responsibilities"] + ["Maintain accurate CRM notes"]
        edit_payload["compensation_amount"] = 5200
        edit_payload["required_topics_config"] = [
            {"topic_id": self.topic_id, "is_mandatory": True, "passing_score": 75}
        ]
        r_put = self.client.put(f"/api/admin/tasks/{tid}", headers=self.officer_headers, json=edit_payload)
        self.assertEqual(r_put.status_code, 200, r_put.get_data(as_text=True))

        r_after = self.client.get(f"/api/admin/tasks/{tid}", headers=self.officer_headers)
        after = r_after.get_json()["data"]
        self.assertEqual(len(after["responsibilities"]), 3)
        self.assertEqual(after["payout"], "KES 5,200 / day")
        self.assertEqual(after["required_topics_config"][0]["passing_score"], 75.0)
        self.assertEqual(after["employer_name"], "VerifyMesh Partner Network")

    def test_02_agent_full_journey_statuses_fail_retake_eligibility_and_apply(self):
        """Scenarios 5-15: Discovery, details, all qualification statuses, fail, retake, pass, block/allow apply."""
        _, _, ag_headers = self._create_isolated_agent()

        # Create task requiring 6m experience, 1 cert, and 1 topic with custom passing_score 80%
        task_payload = {
            "task_name": "Stage 5 Agent Journey Qualification Task",
            "employer_name": "VerifyMesh QA Operations",
            "category_id": self.category_id,
            "role_purpose": "Validate end-to-end deterministic qualification gating.",
            "description": "Execute customer and sales verification workflows strictly following deterministic qualification checkpoints.",
            "responsibilities": ["Execute structured qualification workflows"],
            "deliverables_structured": [
                {"description": "Complete weekly verification targets", "target_quantity": 10, "measurement_unit": "reviews", "reporting_period": "Weekly"}
            ],
            "skills_specification": {"mandatory": ["CRM Management"], "preferred": ["Active Listening"]},
            "tools_and_resources": ["VerifyMesh Portal"],
            "work_arrangement": "Hybrid",
            "location": "Nairobi",
            "working_hours": "09:00-17:00 EAT",
            "expected_duration": "3 months",
            "start_date": "2027-01-10",
            "payment_type": "Task-Based",
            "currency": "KES",
            "compensation_amount": 3500,
            "payment_terms": "Paid upon milestone completion",
            "payment_frequency": "Per Completed Task",
            "positions_count": 2,
            "application_deadline": "2027-12-31",
            "minimum_experience_months": 6,
            "required_certification_ids": [self.cert_id],
            "exam_required": True,
            "required_topics_config": [
                {"topic_id": self.topic_id, "is_mandatory": True, "passing_score": 80}
            ],
            "status": "ACTIVE",
        }
        r_task = self.client.post("/api/admin/tasks", headers=self.officer_headers, json=task_payload)
        self.assertEqual(r_task.status_code, 201)
        tid = r_task.get_json()["data"]["task_id"]
        self.created_task_ids.append(tid)

        # Scenario 5-9: Discovery + Details + Zero ML fields + Missing/Not Started statuses
        r_list = self.client.get("/api/competency/tasks", headers=ag_headers)
        self.assertEqual(r_list.status_code, 200)
        self.assertTrue(any(t["task_id"] == tid for t in r_list.get_json()["tasks"]))

        r_det = self.client.get(f"/api/competency/tasks/{tid}", headers=ag_headers)
        self.assertEqual(r_det.status_code, 200)
        d = r_det.get_json()["data"]
        self.assertEqual(d["employer_name"], "VerifyMesh QA Operations")
        self.assertEqual(d["payout"], "KES 3,500 / task")
        self.assertEqual(d["required_topics"][0]["passing_threshold"], 80.0)
        self.assertEqual(d["required_topics"][0]["status"], "Not Started")
        self.assertEqual(d["prerequisites"]["certification_status"], "Missing")
        self.assertEqual(d["prerequisites"]["experience_status"], "Insufficient")
        self.assertFalse(d["can_apply"])
        for forbidden in ("suitability_score", "suitability_percent", "advisory_tier", "contributing_factors", "predicted_competency", "confidence"):
            self.assertNotIn(forbidden, d)

        # Scenario 14: Backend rejects ineligible Agent application
        r_bad_apply = self.client.post(f"/api/competency/tasks/{tid}/apply", headers=ag_headers, json={})
        self.assertEqual(r_bad_apply.status_code, 400)

        # Scenario 10: Pending Verification -> Rejected -> Verified for both Certification & Experience
        r_cert = self.client.post(
            "/api/competency/certifications",
            headers=ag_headers,
            json={
                "certification_id": self.cert_id,
                "issuing_organization": "VerifyMesh Board",
                "certificate_number": f"CERT-S5-{uuid.uuid4().hex[:6]}",
                "credential_url": "https://verify.example.com/cert",
                "issue_date": "2025-01-15",
            },
        )
        self.assertEqual(r_cert.status_code, 201, r_cert.get_data(as_text=True))
        ag_cert_id = r_cert.get_json()["data"]["agent_certification_id"]

        r_exp = self.client.post(
            "/api/competency/experiences",
            headers=ag_headers,
            json={
                "job_title": "Sales Operations Associate",
                "company": "Acme Partners Ltd",
                "work_category": "Sales",
                "start_date": "2024-01-01",
                "end_date": "2024-10-01",
                "is_current": False,
                "description": "Managed B2B outbound pipeline.",
                "supervisor_name": "Jane Doe",
                "supervisor_email": "jane.doe@acmepartners.example.com",
            },
        )
        self.assertEqual(r_exp.status_code, 201, r_exp.get_data(as_text=True))
        exp_id = r_exp.get_json()["data"]["experience_id"]

        d_pend = self.client.get(f"/api/competency/tasks/{tid}", headers=ag_headers).get_json()["data"]
        self.assertEqual(d_pend["prerequisites"]["certification_status"], "Pending Verification")
        self.assertEqual(d_pend["prerequisites"]["experience_status"], "Pending Verification")

        # Reject both -> verify Rejected statuses and still blocked
        self.assertEqual(
            self.client.post(
                f"/api/admin/verifications/certifications/{ag_cert_id}/review",
                headers=self.officer_headers,
                json={"decision": "REJECTED", "rejection_reason": "Unclear scan"},
            ).status_code,
            200,
        )
        self.assertEqual(
            self.client.post(
                f"/api/admin/verifications/experiences/{exp_id}/review",
                headers=self.officer_headers,
                json={"decision": "REJECTED", "rejection_reason": "Missing dates"},
            ).status_code,
            200,
        )
        d_rej = self.client.get(f"/api/competency/tasks/{tid}", headers=ag_headers).get_json()["data"]
        self.assertEqual(d_rej["prerequisites"]["certification_status"], "Rejected")
        self.assertEqual(d_rej["prerequisites"]["experience_status"], "Rejected")
        self.assertEqual(self.client.post(f"/api/competency/tasks/{tid}/apply", headers=ag_headers, json={}).status_code, 400)

        # Verify both -> statuses become Verified, assessment still Not Started
        self.assertEqual(
            self.client.post(
                f"/api/admin/verifications/certifications/{ag_cert_id}/review",
                headers=self.officer_headers,
                json={"decision": "VERIFIED"},
            ).status_code,
            200,
        )
        self.assertEqual(
            self.client.post(
                f"/api/admin/verifications/experiences/{exp_id}/review",
                headers=self.officer_headers,
                json={"decision": "VERIFIED"},
            ).status_code,
            200,
        )
        d_ver = self.client.get(f"/api/competency/tasks/{tid}", headers=ag_headers).get_json()["data"]
        self.assertEqual(d_ver["prerequisites"]["certification_status"], "Verified")
        self.assertEqual(d_ver["prerequisites"]["experience_status"], "Verified")
        self.assertEqual(d_ver["state"], "Assessment Needed")

        # Start attempt -> In Progress status check
        r_start1 = self.client.post(
            f"/api/competency/topics/{self.topic_id}/start-attempt",
            headers=ag_headers,
            json={"task_id": tid},
        )
        self.assertEqual(r_start1.status_code, 201, r_start1.get_data(as_text=True))
        att1 = r_start1.get_json()["data"]["attempt_id"]

        d_prog = self.client.get(f"/api/competency/tasks/{tid}", headers=ag_headers).get_json()["data"]
        self.assertEqual(d_prog["required_topics"][0]["status"], "In Progress")

        # Scenario 11: Submit wrong answers -> Failed (against custom 80% threshold)
        wrong_ans = self._build_answers_for_attempt(att1, self.topic_id, want_pass=False)
        r_sub1 = self.client.post(
            f"/api/competency/topics/{self.topic_id}/submit",
            headers=ag_headers,
            json={"attempt_id": att1, "task_id": tid, "answers": wrong_ans},
        )
        self.assertEqual(r_sub1.status_code, 200, r_sub1.get_data(as_text=True))
        sub1_data = r_sub1.get_json()["data"]
        self.assertFalse(sub1_data["passed"])
        self.assertEqual(sub1_data["passing_score"], 80.0)

        r_att1_det = self.client.get(f"/api/competency/attempts/{att1}", headers=ag_headers)
        self.assertEqual(r_att1_det.status_code, 200)
        self.assertEqual(r_att1_det.get_json()["data"]["passing_score"], 80.0)

        d_fail = self.client.get(f"/api/competency/tasks/{tid}", headers=ag_headers).get_json()["data"]
        self.assertEqual(d_fail["required_topics"][0]["status"], "Failed")
        self.assertEqual(d_fail["prerequisites"]["assessment_status"], "Failed")
        self.assertEqual(self.client.post(f"/api/competency/tasks/{tid}/apply", headers=ag_headers, json={}).status_code, 400)

        # Scenario 12: Retake workflow (Retake request + Officer approve + cooldown clear on isolated attempt + retake pass)
        r_req = self.client.post(
            f"/api/competency/topics/{self.topic_id}/retake-request",
            headers=ag_headers,
            json={"reason": "Connection dropped during assessment attempt."},
        )
        self.assertEqual(r_req.status_code, 201, r_req.get_data(as_text=True))
        retake_id = r_req.get_json()["data"]["request_id"]
        self.temp_retake_ids.append(retake_id)
        self.assertEqual(
            self.client.post(
                f"/api/admin/retake-requests/{retake_id}/review",
                headers=self.officer_headers,
                json={"decision": "APPROVED", "review_notes": "Approved for retake"},
            ).status_code,
            200,
        )

        # Backdate cooldown ONLY for this isolated test attempt so retake executes immediately
        conn = db.get_mysql_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE assessment_attempts SET submitted_at = DATE_SUB(NOW(), INTERVAL 15 MINUTE) WHERE attempt_id = %s",
                    (att1,),
                )
                cur.execute(
                    "UPDATE agent_topic_results SET completed_at = DATE_SUB(NOW(), INTERVAL 15 MINUTE) WHERE attempt_id = %s",
                    (att1,),
                )
                conn.commit()
        finally:
            conn.close()

        r_start2 = self.client.post(
            f"/api/competency/topics/{self.topic_id}/start-attempt",
            headers=ag_headers,
            json={"task_id": tid},
        )
        self.assertEqual(r_start2.status_code, 201, r_start2.get_data(as_text=True))
        att2 = r_start2.get_json()["data"]["attempt_id"]
        pass_ans = self._build_answers_for_attempt(att2, self.topic_id, want_pass=True)
        r_sub2 = self.client.post(
            f"/api/competency/topics/{self.topic_id}/submit",
            headers=ag_headers,
            json={"attempt_id": att2, "task_id": tid, "answers": pass_ans},
        )
        self.assertEqual(r_sub2.status_code, 200, r_sub2.get_data(as_text=True))
        self.assertTrue(r_sub2.get_json()["data"]["passed"])

        # Scenario 13: Deterministic eligibility updates -> Ready to Apply
        d_ready = self.client.get(f"/api/competency/tasks/{tid}", headers=ag_headers).get_json()["data"]
        self.assertEqual(d_ready["required_topics"][0]["status"], "Passed")
        self.assertEqual(d_ready["prerequisites"]["assessment_status"], "Passed")
        self.assertEqual(d_ready["state"], "Ready to Apply")
        self.assertTrue(d_ready["can_apply"])

        # Scenario 15: Eligible Agent applies cleanly; duplicate application rejected
        r_apply = self.client.post(
            f"/api/competency/tasks/{tid}/apply",
            headers=ag_headers,
            json={"notes": "Available immediately for onboarding."},
        )
        self.assertEqual(r_apply.status_code, 201, r_apply.get_data(as_text=True))
        d_applied = self.client.get(f"/api/competency/tasks/{tid}", headers=ag_headers).get_json()["data"]
        self.assertEqual(d_applied["application_status"], "Application Submitted")
        self.assertFalse(d_applied["can_apply"])

        r_dup = self.client.post(f"/api/competency/tasks/{tid}/apply", headers=ag_headers, json={})
        self.assertEqual(r_dup.status_code, 400)

    def test_03_edge_cases_validation_existing_integrity_and_rbac(self):
        """Scenarios 16-17 & edge cases: Long text, omitted optional fields, validation, RBAC, legacy tasks."""
        _, _, ag_headers = self._create_isolated_agent()

        # Edge Case A: Long description (>1600 chars) & omitted optional fields
        long_desc = "Detailed enterprise task scope. " * 60
        r_opt = self.client.post(
            "/api/admin/tasks",
            headers=self.officer_headers,
            json={
                "task_name": "Stage 5 Minimal Optional Fields Task",
                "category_id": self.category_id,
                "description": long_desc,
                "work_arrangement": "Remote",
                "payment_type": "Hourly",
                "currency": "KES",
                "hourly_rate_min": 900,
                "positions_count": 1,
                "application_deadline": "2027-12-31",
                "exam_required": False,
                "status": "ACTIVE",
            },
        )
        self.assertEqual(r_opt.status_code, 201, r_opt.get_data(as_text=True))
        min_tid = r_opt.get_json()["data"]["task_id"]
        self.created_task_ids.append(min_tid)

        d_min = self.client.get(f"/api/competency/tasks/{min_tid}", headers=ag_headers).get_json()["data"]
        self.assertGreater(len(d_min["description"]), 1500)
        self.assertIsNone(d_min["employer_name"])
        self.assertIsNone(d_min["role_purpose"])
        self.assertEqual(d_min["tools_and_resources"], [])
        self.assertEqual(d_min["responsibilities"], [])
        self.assertEqual(d_min["payout"], "KES 900 / hr")
        self.assertTrue(d_min["can_apply"])

        # Edge Case B: API validation errors
        bad_payloads = [
            {"task_name": "Task 1", "category_id": self.category_id, "status": "DRAFT"},
            {
                "task_name": "Valid Hybrid Without Location",
                "category_id": self.category_id,
                "description": "Sufficiently long description for validation testing.",
                "work_arrangement": "Hybrid",
                "payment_type": "Hourly",
                "hourly_rate_min": 500,
                "positions_count": 1,
                "application_deadline": "2027-12-31",
                "status": "ACTIVE",
            },
            {
                "task_name": "Invalid Threshold Out Of Range",
                "category_id": self.category_id,
                "description": "Sufficiently long description for validation testing.",
                "work_arrangement": "Remote",
                "payment_type": "Hourly",
                "hourly_rate_min": 500,
                "positions_count": 1,
                "application_deadline": "2027-12-31",
                "exam_required": True,
                "required_topics_config": [{"topic_id": self.topic_id, "passing_score": 105}],
                "status": "ACTIVE",
            },
        ]
        for bad in bad_payloads:
            r_bad = self.client.post("/api/admin/tasks", headers=self.officer_headers, json=bad)
            self.assertEqual(r_bad.status_code, 400, f"Expected 400 for {bad}")

        # Scenario 16: Existing tasks #10, #276, #277, #278 & application #262 preserved
        r_admin_all = self.client.get("/api/admin/tasks", headers=self.officer_headers)
        self.assertEqual(r_admin_all.status_code, 200)
        by_id = {t["task_id"]: t for t in r_admin_all.get_json()["data"]}
        for eid in (10, 276, 277, 278):
            self.assertIn(eid, by_id)
            self.assertEqual(by_id[eid]["status"], "ACTIVE")
        self.assertEqual(by_id[278]["assigned_count"], 1)
        self.assertEqual(by_id[278]["remaining_positions"], 1)
        self.assertGreaterEqual(len(by_id[10]["responsibilities"]), 3)
        self.assertGreaterEqual(len(by_id[10]["deliverables_structured"]), 4)

        # Scenario 17: Role permissions (RBAC) across Platform Admin, Workforce Officer, Agent
        self.assertEqual(self.client.get("/api/admin/tasks", headers=ag_headers).status_code, 403)
        self.assertEqual(self.client.post("/api/admin/tasks", headers=ag_headers, json={}).status_code, 403)
        self.assertEqual(self.client.get("/api/platform-admin/overview", headers=ag_headers).status_code, 403)
        self.assertEqual(self.client.get("/api/platform-admin/overview", headers=self.officer_headers).status_code, 403)
        self.assertEqual(self.client.get("/api/platform-admin/overview", headers=self.padmin_headers).status_code, 200)
        self.assertEqual(self.client.get("/api/admin/tasks", headers=self.officer_headers).status_code, 200)
        self.assertEqual(self.client.get("/api/competency/tasks", headers=ag_headers).status_code, 200)


if __name__ == "__main__":
    unittest.main()
