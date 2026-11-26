"""
Stage 1 Integration Tests — VerifyMesh Task Specification, Creation, Editing & Agent Retrieval APIs
Covers:
1. Preservation of all 4 existing tasks (#10, #276, #277, #278) and application #262
2. Creating a task with full structured specification (overview, responsibilities,
   deliverables with optional targets, mandatory/preferred skills, tools, extended
   work arrangement, Daily/Task-Based compensation, per-topic thresholds & mandatory flags)
3. Editing via partial PUT preserves omitted structured fields and topic thresholds
4. Optional fields remain NULL/empty with zero fabricated defaults (including payout)
5. Agent retrieval on /api/competency/tasks/<id> exposes full specification + granular
   eligibility statuses without leaking internal Stage 2 ML outputs or DRAFT tasks
6. Strict RBAC enforcement across Workforce Officer and Agent roles.
"""

import os
import sys
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import backend.db as db
from backend.app import create_app
from backend.auth_routes import generate_auth_token


class TestStage1TaskSpecificationAPI(unittest.TestCase):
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
                    """
                    SELECT user_id, role
                    FROM users
                    WHERE role IN ('WORKFORCE_OFFICER', 'Workforce Officer')
                      AND is_active = 1
                    ORDER BY user_id ASC
                    LIMIT 1
                    """
                )
                officer = cur.fetchone()
                if not officer:
                    raise unittest.SkipTest("No active Workforce Officer user found.")
                cls.officer_id = officer["user_id"]
                cls.officer_role = officer["role"]

                cur.execute(
                    """
                    SELECT u.user_id, u.role
                    FROM users u
                    JOIN agents a ON u.user_id = a.user_id
                    WHERE u.role IN ('AGENT', 'Agent')
                      AND u.is_active = 1
                    ORDER BY u.user_id ASC
                    LIMIT 1
                    """
                )
                agent = cur.fetchone()
                if not agent:
                    raise unittest.SkipTest("No active Agent user found.")
                cls.agent_user_id = agent["user_id"]
                cls.agent_role = agent["role"]
        finally:
            conn.close()

        cls.officer_headers = {
            "Authorization": f"Bearer {generate_auth_token(cls.officer_id, cls.officer_role)}"
        }
        cls.agent_headers = {
            "Authorization": f"Bearer {generate_auth_token(cls.agent_user_id, cls.agent_role)}"
        }

    def setUp(self):
        self.created_task_ids = []

    def tearDown(self):
        if not self.created_task_ids:
            return
        conn = db.get_mysql_connection()
        if not conn:
            return
        try:
            with conn.cursor() as cur:
                for tid in self.created_task_ids:
                    cur.execute("DELETE FROM task_applications WHERE task_id = %s", (tid,))
                    cur.execute("DELETE FROM task_assessment_topics WHERE task_id = %s", (tid,))
                    cur.execute("DELETE FROM task_certifications WHERE task_id = %s", (tid,))
                    cur.execute("DELETE FROM task_skills WHERE task_id = %s", (tid,))
                    cur.execute("DELETE FROM task_requirements WHERE task_id = %s", (tid,))
                    cur.execute("DELETE FROM tasks WHERE task_id = %s", (tid,))
            conn.commit()
        finally:
            conn.close()

    def test_01_existing_tasks_and_applications_preserved(self):
        """Existing tasks (#10, #276, #277, #278) and application #262 remain intact and load cleanly."""
        r_admin = self.client.get("/api/admin/tasks", headers=self.officer_headers)
        self.assertEqual(r_admin.status_code, 200)
        admin_tasks = r_admin.get_json().get("data", [])
        admin_by_id = {t["task_id"]: t for t in admin_tasks}

        for expected_id in (10, 276, 277, 278):
            self.assertIn(expected_id, admin_by_id, f"Existing task #{expected_id} must remain preserved.")

        # Verify task #278 staffing preserves existing Assigned application #262
        self.assertEqual(admin_by_id[278]["assigned_count"], 1)
        self.assertEqual(admin_by_id[278]["remaining_positions"], 1)

        # Verify single task detail works cleanly for legacy tasks
        r_detail = self.client.get("/api/admin/tasks/10", headers=self.officer_headers)
        self.assertEqual(r_detail.status_code, 200)
        d10 = r_detail.get_json()["data"]
        self.assertEqual(d10["task_name"], "B2B SaaS Inside Sales Representative")
        self.assertIsInstance(d10["responsibilities"], list)
        self.assertIsInstance(d10["deliverables_structured"], list)
        self.assertIsInstance(d10["tools_and_resources"], list)

        # Agent can list and view task #10 cleanly
        r_ag = self.client.get("/api/competency/tasks/10", headers=self.agent_headers)
        self.assertEqual(r_ag.status_code, 200)
        ag10 = r_ag.get_json()["data"]
        self.assertEqual(ag10["task_id"], 10)
        self.assertIn("prerequisites", ag10)
        self.assertIn("certification_status", ag10["prerequisites"])
        self.assertIn("experience_status", ag10["prerequisites"])
        self.assertIn("assessment_status", ag10["prerequisites"])

    def test_02_create_edit_preserve_and_retrieve_full_specification(self):
        """Workforce Officer creates full specification, Agent views it without ML leakage, and partial edit preserves fields."""
        full_payload = {
            "task_name": "Enterprise Field Onboarding Specialist Test",
            "employer_name": "VerifyMesh Partner Operations",
            "category_id": 1,
            "description": "Lead structured client onboarding workshops and account setup across East Africa enterprise customers.",
            "role_purpose": "Accelerate customer time-to-value during the first 30 days after contract activation.",
            "intended_outcome": "Achieve 95% onboarding completion within SLA windows.",
            "target_stakeholders": "Enterprise HR Directors & Workforce Managers",
            "responsibilities": [
                "Conduct kickoff alignment calls with client stakeholders.",
                "Configure client verification checklists and guide training.",
            ],
            "deliverables_structured": [
                {
                    "description": "Complete client kickoff sessions",
                    "target_quantity": 10,
                    "measurement_unit": "sessions",
                    "reporting_period": "Monthly",
                    "notes": "Logged in onboarding tracker",
                },
                {
                    "description": "Publish onboarding completion handover pack",
                },
            ],
            "skills_specification": {
                "mandatory": ["Consultative Selling", "Customer Communication"],
                "preferred": ["CRM Management", "Presentation Design"],
            },
            "tools_and_resources": ["HubSpot CRM", "Google Meet", "VerifyMesh Admin Console"],
            "work_arrangement": "Hybrid",
            "location": "Nairobi, Kenya",
            "working_hours": "Mon-Fri, 08:30-17:00 EAT",
            "expected_duration": "4 months",
            "start_date": "2027-01-15",
            "work_conditions": "Monthly client site visits within Nairobi metro.",
            "payment_type": "Daily",
            "currency": "KES",
            "compensation_amount": 4500,
            "payment_terms": "Net 14 upon milestone sign-off",
            "payment_frequency": "Bi-weekly",
            "positions_count": 2,
            "application_deadline": "2027-12-31",
            "minimum_experience_months": 6,
            "required_certification_ids": [2],
            "exam_required": True,
            "required_topics_config": [
                {"topic_id": 1, "is_mandatory": True, "passing_score": 80},
                {"topic_id": 2, "is_mandatory": False, "passing_score": 65},
            ],
            "status": "ACTIVE",
        }

        r_create = self.client.post("/api/admin/tasks", headers=self.officer_headers, json=full_payload)
        self.assertEqual(r_create.status_code, 201, r_create.get_data(as_text=True))
        new_id = r_create.get_json()["data"]["task_id"]
        self.created_task_ids.append(new_id)

        # 1. Admin detail retrieval check
        r_get_admin = self.client.get(f"/api/admin/tasks/{new_id}", headers=self.officer_headers)
        self.assertEqual(r_get_admin.status_code, 200)
        d = r_get_admin.get_json()["data"]
        self.assertEqual(d["employer_name"], "VerifyMesh Partner Operations")
        self.assertEqual(d["role_purpose"], full_payload["role_purpose"])
        self.assertEqual(d["intended_outcome"], full_payload["intended_outcome"])
        self.assertEqual(d["target_stakeholders"], full_payload["target_stakeholders"])
        self.assertEqual(d["responsibilities"], full_payload["responsibilities"])
        self.assertEqual(len(d["deliverables_structured"]), 2)
        self.assertEqual(d["deliverables_structured"][0]["target_quantity"], 10)
        self.assertIsNone(d["deliverables_structured"][1]["target_quantity"])
        self.assertEqual(d["skills_specification"]["mandatory"], ["Consultative Selling", "Customer Communication"])
        self.assertEqual(d["skills_specification"]["preferred"], ["CRM Management", "Presentation Design"])
        self.assertEqual(d["tools_and_resources"], ["HubSpot CRM", "Google Meet", "VerifyMesh Admin Console"])
        self.assertEqual(d["working_hours"], "Mon-Fri, 08:30-17:00 EAT")
        self.assertEqual(d["start_date"], "2027-01-15")
        self.assertEqual(d["payment_type"], "Daily")
        self.assertEqual(d["compensation_amount"], 4500.0)
        self.assertEqual(d["payout"], "KES 4,500 / day")
        self.assertEqual(d["payment_terms"], "Net 14 upon milestone sign-off")
        self.assertEqual(d["payment_frequency"], "Bi-weekly")

        topics_by_id = {cfg["topic_id"]: cfg for cfg in d["required_topics_config"]}
        self.assertEqual(topics_by_id[1]["passing_score"], 80.0)
        self.assertTrue(topics_by_id[1]["is_mandatory"])
        self.assertEqual(topics_by_id[2]["passing_score"], 65.0)
        self.assertFalse(topics_by_id[2]["is_mandatory"])

        # 2. Agent detail retrieval check (strictly no Stage 2 ML leakage)
        r_get_agent = self.client.get(f"/api/competency/tasks/{new_id}", headers=self.agent_headers)
        self.assertEqual(r_get_agent.status_code, 200)
        ag = r_get_agent.get_json()["data"]
        self.assertEqual(ag["employer_name"], "VerifyMesh Partner Operations")
        self.assertEqual(ag["responsibilities"], full_payload["responsibilities"])
        self.assertEqual(ag["tools_and_resources"], full_payload["tools_and_resources"])
        self.assertEqual(ag["payout"], "KES 4,500 / day")
        self.assertEqual(ag["remaining_positions"], 2)

        agent_topics = {rt["topic_id"]: rt for rt in ag["required_topics"]}
        self.assertEqual(agent_topics[1]["passing_score"], 80.0)
        self.assertIn(agent_topics[1]["status"], ("Not Started", "In Progress", "Failed", "Passed"))
        for forbidden_key in ("suitability_score", "suitability_percent", "advisory_tier", "contributing_factors"):
            self.assertNotIn(forbidden_key, ag)

        # 3. Partial edit updating only working_hours preserves all other specification & topic configs
        r_upd = self.client.put(
            f"/api/admin/tasks/{new_id}",
            headers=self.officer_headers,
            json={
                "task_name": full_payload["task_name"],
                "category_id": 1,
                "description": full_payload["description"],
                "work_arrangement": "Hybrid",
                "location": "Nairobi, Kenya",
                "working_hours": "Mon-Fri, 09:00-17:30 EAT",
                "payment_type": "Daily",
                "compensation_amount": 4500,
                "positions_count": 2,
                "application_deadline": "2027-12-31",
                "status": "ACTIVE",
            },
        )
        self.assertEqual(r_upd.status_code, 200, r_upd.get_data(as_text=True))

        r_after = self.client.get(f"/api/admin/tasks/{new_id}", headers=self.officer_headers)
        d_after = r_after.get_json()["data"]
        self.assertEqual(d_after["working_hours"], "Mon-Fri, 09:00-17:30 EAT")
        self.assertEqual(d_after["employer_name"], "VerifyMesh Partner Operations")
        self.assertEqual(d_after["responsibilities"], full_payload["responsibilities"])
        self.assertEqual(len(d_after["deliverables_structured"]), 2)
        self.assertEqual(d_after["tools_and_resources"], full_payload["tools_and_resources"])
        self.assertEqual({cfg["topic_id"]: cfg["passing_score"] for cfg in d_after["required_topics_config"]}[1], 80.0)

    def test_03_optional_fields_draft_visibility_and_rbac(self):
        """Optional fields remain None/[], Task-Based payout formats properly, Agents cannot see DRAFTs or mutate tasks."""
        draft_payload = {
            "task_name": "Draft Telemetry Audit Task",
            "category_id": 2,
            "description": "Draft task with no compensation or optional specification fields set yet.",
            "work_arrangement": "Remote",
            "positions_count": 1,
            "status": "DRAFT",
            "exam_required": False,
        }
        r_draft = self.client.post("/api/admin/tasks", headers=self.officer_headers, json=draft_payload)
        self.assertEqual(r_draft.status_code, 201)
        draft_id = r_draft.get_json()["data"]["task_id"]
        self.created_task_ids.append(draft_id)

        # Payout must NOT invent "KES 2,500 / hr" when unset
        r_draft_admin = self.client.get(f"/api/admin/tasks/{draft_id}", headers=self.officer_headers)
        d_draft = r_draft_admin.get_json()["data"]
        self.assertIsNone(d_draft["payout"])
        self.assertIsNone(d_draft["employer_name"])
        self.assertIsNone(d_draft["working_hours"])
        self.assertEqual(d_draft["responsibilities"], [])

        # Agent MUST receive 404 on DRAFT task and 403 on task creation/update
        self.assertEqual(
            self.client.get(f"/api/competency/tasks/{draft_id}", headers=self.agent_headers).status_code,
            404,
        )
        self.assertEqual(
            self.client.post("/api/admin/tasks", headers=self.agent_headers, json=draft_payload).status_code,
            403,
        )
        self.assertEqual(
            self.client.put(f"/api/admin/tasks/{draft_id}", headers=self.agent_headers, json=draft_payload).status_code,
            403,
        )

        # Task-Based active task check
        tb_payload = {
            "task_name": "Task Based Verification Audit",
            "category_id": 2,
            "description": "Complete a structured quality verification audit for partner documentation.",
            "work_arrangement": "Remote",
            "payment_type": "Task-Based",
            "currency": "KES",
            "compensation_amount": 18000,
            "positions_count": 1,
            "application_deadline": "2027-12-31",
            "status": "ACTIVE",
            "exam_required": False,
        }
        r_tb = self.client.post("/api/admin/tasks", headers=self.officer_headers, json=tb_payload)
        self.assertEqual(r_tb.status_code, 201)
        tb_id = r_tb.get_json()["data"]["task_id"]
        self.created_task_ids.append(tb_id)

        r_tb_agent = self.client.get(f"/api/competency/tasks/{tb_id}", headers=self.agent_headers)
        self.assertEqual(r_tb_agent.status_code, 200)
        self.assertEqual(r_tb_agent.get_json()["data"]["payout"], "KES 18,000 / task")


if __name__ == "__main__":
    unittest.main()
