"""
VerifyMesh — Optional Post-Shortlist Live Verification Tests
Tests:
1. RBAC enforcement (Agents get 403 Forbidden; Workforce Officers allowed)
2. Validation on schedule-live-check and complete-live-check endpoints
3. End-to-end DB lifecycle: schedule -> Shortlisted -> PASSED / FAILED -> Rejected
4. Visibility in get_task_applicants() and get_agent_applications()
"""

import unittest
from backend.app import create_app
from backend.auth_routes import generate_auth_token
import backend.db as db


class TestLiveVerification(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = create_app()
        cls.client = cls.app.test_client()
        cls.officer_token = generate_auth_token(2, "WORKFORCE_OFFICER")
        cls.officer_headers = {"Authorization": f"Bearer {cls.officer_token}"}
        cls.agent_token = generate_auth_token(1, "AGENT")
        cls.agent_headers = {"Authorization": f"Bearer {cls.agent_token}"}

    def setUp(self):
        """Create an isolated temporary task_applications row if possible, cleaned up in tearDown."""
        self.temp_app_id = None
        self.temp_agent_id = None
        self.temp_task_id = None
        self.temp_user_id = None

        conn = db.get_mysql_connection()
        if not conn:
            self.skipTest("MySQL unavailable")
        try:
            with conn.cursor() as cur:
                # Find an agent + task pair that does NOT already have an application
                cur.execute(
                    """
                    SELECT a.agent_id, a.user_id, t.task_id
                    FROM agents a
                    CROSS JOIN tasks t
                    LEFT JOIN task_applications ta
                      ON ta.agent_id = a.agent_id AND ta.task_id = t.task_id
                    WHERE ta.application_id IS NULL
                    LIMIT 1
                    """
                )
                pair = cur.fetchone()
                if not pair:
                    self.skipTest("No free (agent_id, task_id) pair available for isolated test")

                self.temp_agent_id = pair["agent_id"]
                self.temp_user_id = pair["user_id"]
                self.temp_task_id = pair["task_id"]

                cur.execute(
                    """
                    INSERT INTO task_applications (agent_id, task_id, status, notes)
                    VALUES (%s, %s, 'Application Submitted', 'Live verification test row')
                    """,
                    (self.temp_agent_id, self.temp_task_id),
                )
                self.temp_app_id = cur.lastrowid
                conn.commit()
        finally:
            conn.close()

    def tearDown(self):
        if self.temp_app_id:
            conn = db.get_mysql_connection()
            if conn:
                try:
                    with conn.cursor() as cur:
                        cur.execute(
                            "DELETE FROM audit_logs WHERE entity_type = 'task_applications' AND entity_id = %s",
                            (self.temp_app_id,),
                        )
                        cur.execute(
                            "DELETE FROM task_applications WHERE application_id = %s",
                            (self.temp_app_id,),
                        )
                        conn.commit()
                finally:
                    conn.close()

    def test_01_rbac_blocks_agent(self):
        r = self.client.post(
            f"/api/admin/applications/{self.temp_app_id}/schedule-live-check",
            json={"scheduled_at": "2026-12-01T10:00", "meeting_url": "https://meet.google.com/abc-defg-hij"},
            headers=self.agent_headers,
        )
        self.assertEqual(r.status_code, 403)

        r2 = self.client.post(
            f"/api/admin/applications/{self.temp_app_id}/complete-live-check",
            json={"outcome": "PASSED"},
            headers=self.agent_headers,
        )
        self.assertEqual(r2.status_code, 403)

    def test_02_validation_rejects_bad_inputs(self):
        r_bad_url = self.client.post(
            f"/api/admin/applications/{self.temp_app_id}/schedule-live-check",
            json={"scheduled_at": "2026-12-01T10:00", "meeting_url": "not-a-url"},
            headers=self.officer_headers,
        )
        self.assertEqual(r_bad_url.status_code, 400)

        r_bad_outcome = self.client.post(
            f"/api/admin/applications/{self.temp_app_id}/complete-live-check",
            json={"outcome": "MAYBE"},
            headers=self.officer_headers,
        )
        self.assertEqual(r_bad_outcome.status_code, 400)

    def test_03_schedule_and_pass_live_check(self):
        r = self.client.post(
            f"/api/admin/applications/{self.temp_app_id}/schedule-live-check",
            json={
                "scheduled_at": "2026-12-01T10:30",
                "meeting_url": "https://meet.google.com/test-live-check",
                "notes": "Verify product knowledge scenario",
            },
            headers=self.officer_headers,
        )
        self.assertEqual(r.status_code, 200)
        body = r.get_json()
        self.assertTrue(body["success"])
        self.assertEqual(body["data"]["status"], "Shortlisted")
        self.assertEqual(body["data"]["live_check_status"], "SCHEDULED")

        # Verify visibility in Workforce Officer applicants list and Agent applications list
        applicants = db.get_task_applicants(self.temp_task_id)
        matched_admin = next((a for a in applicants if a["application_id"] == self.temp_app_id), None)
        self.assertIsNotNone(matched_admin)
        self.assertEqual(matched_admin["live_check_status"], "SCHEDULED")
        self.assertEqual(matched_admin["live_check_meeting_url"], "https://meet.google.com/test-live-check")

        agent_apps = db.get_agent_applications(self.temp_user_id)
        matched_agent = next((a for a in agent_apps if a["application_id"] == self.temp_app_id), None)
        self.assertIsNotNone(matched_agent)
        self.assertEqual(matched_agent["live_check_status"], "SCHEDULED")

        # Mark PASSED
        r_pass = self.client.post(
            f"/api/admin/applications/{self.temp_app_id}/complete-live-check",
            json={"outcome": "PASSED", "notes": "Answered live follow-up clearly"},
            headers=self.officer_headers,
        )
        self.assertEqual(r_pass.status_code, 200)
        self.assertEqual(r_pass.get_json()["data"]["live_check_status"], "PASSED")
        self.assertEqual(r_pass.get_json()["data"]["status"], "Shortlisted")

    def test_04_fail_live_check_rejects_application(self):
        self.client.post(
            f"/api/admin/applications/{self.temp_app_id}/schedule-live-check",
            json={
                "scheduled_at": "2026-12-01T11:00",
                "meeting_url": "https://meet.google.com/test-fail-check",
            },
            headers=self.officer_headers,
        )
        r_fail = self.client.post(
            f"/api/admin/applications/{self.temp_app_id}/complete-live-check",
            json={"outcome": "FAILED", "notes": "Could not explain basic assessment answers"},
            headers=self.officer_headers,
        )
        self.assertEqual(r_fail.status_code, 200)
        data = r_fail.get_json()["data"]
        self.assertEqual(data["live_check_status"], "FAILED")
        self.assertEqual(data["status"], "Rejected")


if __name__ == "__main__":
    unittest.main()
