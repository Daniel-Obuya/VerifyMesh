"""
VerifyMesh — In-App Assessment Retake Request & Workforce Officer Review Tests
"""

import unittest
from backend.app import create_app
from backend.auth_routes import generate_auth_token
from backend.db import get_mysql_connection


class TestAssessmentRetakeRequests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = create_app()
        cls.client = cls.app.test_client()
        cls.created_request_ids = []

        conn = get_mysql_connection()
        if not conn:
            raise RuntimeError("MySQL connection required")
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT user_id, role FROM users")
                users = cur.fetchall()
                agents = [u for u in users if u["role"] in ("AGENT", "Agent")]
                officers = [u for u in users if u["role"] in ("WORKFORCE_OFFICER", "Workforce Officer")]
                cls.agent_user_id = agents[0]["user_id"]
                cls.officer_user_id = officers[0]["user_id"]

                cur.execute("SELECT topic_id FROM assessment_topics WHERE status = 'ACTIVE' ORDER BY topic_id ASC LIMIT 1")
                cls.topic_id = cur.fetchone()["topic_id"]
        finally:
            conn.close()

        cls.agent_headers = {"Authorization": f"Bearer {generate_auth_token(cls.agent_user_id, 'AGENT')}"}
        cls.officer_headers = {"Authorization": f"Bearer {generate_auth_token(cls.officer_user_id, 'WORKFORCE_OFFICER')}"}

    @classmethod
    def tearDownClass(cls):
        conn = get_mysql_connection()
        if not conn:
            return
        try:
            with conn.cursor() as cur:
                for rid in cls.created_request_ids:
                    cur.execute("DELETE FROM assessment_retake_requests WHERE request_id = %s", (rid,))
                conn.commit()
        finally:
            conn.close()

    def test_retake_request_lifecycle_deny_and_approve(self):
        # 1. Short reason rejected
        r_short = self.client.post(
            f"/api/competency/topics/{self.topic_id}/retake-request",
            headers=self.agent_headers,
            json={"reason": "too short"},
        )
        self.assertEqual(r_short.status_code, 400)

        # 2. Submit valid retake request
        r1 = self.client.post(
            f"/api/competency/topics/{self.topic_id}/retake-request",
            headers=self.agent_headers,
            json={"reason": "Browser crashed mid-assessment due to network drop."},
        )
        self.assertEqual(r1.status_code, 201, r1.get_json())
        req_id1 = r1.get_json()["data"]["request_id"]
        self.created_request_ids.append(req_id1)

        # 3. Duplicate pending prevented
        r_dup = self.client.post(
            f"/api/competency/topics/{self.topic_id}/retake-request",
            headers=self.agent_headers,
            json={"reason": "Another duplicate request for the same topic."},
        )
        self.assertEqual(r_dup.status_code, 400)

        # 4. Workforce Officer sees it in queue
        r_queue = self.client.get("/api/admin/retake-requests", headers=self.officer_headers)
        self.assertEqual(r_queue.status_code, 200)
        self.assertTrue(any(r["request_id"] == req_id1 and r["status"] == "PENDING" for r in r_queue.get_json()["data"]))

        # 5. Denial requires reason
        r_deny_no_note = self.client.post(
            f"/api/admin/retake-requests/{req_id1}/review",
            headers=self.officer_headers,
            json={"decision": "DENIED"},
        )
        self.assertEqual(r_deny_no_note.status_code, 400)

        # 6. Deny with reason
        r_deny = self.client.post(
            f"/api/admin/retake-requests/{req_id1}/review",
            headers=self.officer_headers,
            json={"decision": "DENIED", "review_notes": "Please wait 7 days before appealing."},
        )
        self.assertEqual(r_deny.status_code, 200)

        # 7. Agent submits a second request and Workforce Officer approves (+1 attempt)
        r2 = self.client.post(
            f"/api/competency/topics/{self.topic_id}/retake-request",
            headers=self.agent_headers,
            json={"reason": "Submitting updated appeal with stable internet connection."},
        )
        self.assertEqual(r2.status_code, 201, r2.get_json())
        req_id2 = r2.get_json()["data"]["request_id"]
        self.created_request_ids.append(req_id2)

        r_app = self.client.post(
            f"/api/admin/retake-requests/{req_id2}/review",
            headers=self.officer_headers,
            json={"decision": "APPROVED", "review_notes": "Granted +1 extra attempt"},
        )
        self.assertEqual(r_app.status_code, 200, r_app.get_json())

        # 8. Agent sees APPROVED status
        r_agent_list = self.client.get("/api/competency/retake-requests", headers=self.agent_headers)
        self.assertEqual(r_agent_list.status_code, 200)
        matched = [r for r in r_agent_list.get_json()["data"] if r["request_id"] == req_id2]
        self.assertEqual(len(matched), 1)
        self.assertEqual(matched[0]["status"], "APPROVED")


if __name__ == "__main__":
    unittest.main()
