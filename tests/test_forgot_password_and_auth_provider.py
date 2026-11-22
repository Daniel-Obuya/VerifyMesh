"""
VerifyMesh — Forgot Password OTP Flow & auth_provider (LOCAL, GOOGLE, BOTH) Tests
"""

import unittest
from unittest.mock import patch
from backend.app import create_app
from backend.auth_routes import generate_auth_token
from backend.session_manager import create_session
import backend.db as db


class TestForgotPasswordAndAuthProvider(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = create_app()
        cls.client = cls.app.test_client()

    def setUp(self):
        self.email = "google_reset_test@verifymesh.io"
        self.user_id = None
        conn = db.get_mysql_connection()
        if not conn:
            self.skipTest("MySQL unavailable")
        try:
            with conn.cursor() as cur:
                cur.execute("DELETE FROM email_verifications WHERE email = %s", (self.email,))
                cur.execute("DELETE FROM users WHERE email = %s", (self.email,))
                conn.commit()
        finally:
            conn.close()

    def tearDown(self):
        conn = db.get_mysql_connection()
        if conn:
            try:
                with conn.cursor() as cur:
                    cur.execute("DELETE FROM email_verifications WHERE email = %s", (self.email,))
                    if self.user_id:
                        cur.execute("DELETE FROM user_sessions WHERE user_id = %s", (self.user_id,))
                        cur.execute("DELETE FROM audit_logs WHERE user_id = %s", (self.user_id,))
                        cur.execute("DELETE FROM agents WHERE user_id = %s", (self.user_id,))
                        cur.execute("DELETE FROM users WHERE user_id = %s", (self.user_id,))
                    conn.commit()
            finally:
                conn.close()

    def test_01_google_user_has_null_password_and_can_reset_to_both(self):
        # 1. Provision Google-only user
        user, err = db.find_or_create_google_user(self.email, "Google Test User")
        self.assertIsNone(err)
        self.user_id = user["id"]

        conn = db.get_mysql_connection()
        with conn.cursor() as cur:
            cur.execute("SELECT password_hash, auth_provider FROM users WHERE user_id = %s", (self.user_id,))
            row = cur.fetchone()
        conn.close()
        self.assertIsNone(row["password_hash"])
        self.assertEqual(row["auth_provider"], "GOOGLE")

        # 2. Password login before setting password returns clear 401 message
        r_login = self.client.post("/api/auth/login", json={"email": self.email, "password": "SomePassword1"})
        self.assertEqual(r_login.status_code, 401)
        self.assertIn("Google Sign-In", r_login.get_json()["error"])

        # 3. Create an active session to verify revocation on password reset
        sess = create_session(self.user_id, "AGENT", device_info="OldDevice", ip_address="127.0.0.1")
        token = generate_auth_token(self.user_id, "AGENT", session_id=sess["session_id"])
        headers = {"Authorization": f"Bearer {token}"}
        self.assertEqual(self.client.get("/api/auth/session", headers=headers).status_code, 200)

        # 4. Request password reset OTP (mock SMTP send)
        captured = {}
        def fake_send(recipient_email, recipient_name, code):
            captured["email"] = recipient_email
            captured["code"] = code
            return True

        with patch("backend.auth_routes.send_password_reset_email", side_effect=fake_send):
            r_forgot = self.client.post("/api/auth/forgot-password", json={"email": self.email})
        self.assertEqual(r_forgot.status_code, 200)
        self.assertEqual(captured.get("email"), self.email)
        self.assertEqual(len(captured.get("code", "")), 6)

        # 5. Reset password with OTP -> upgrades auth_provider to BOTH and revokes active sessions
        r_reset = self.client.post(
            "/api/auth/reset-password",
            json={
                "email": self.email,
                "code": captured["code"],
                "new_password": "NewPassword123",
                "confirm_password": "NewPassword123",
            },
        )
        self.assertEqual(r_reset.status_code, 200)
        self.assertEqual(r_reset.get_json()["auth_provider"], "BOTH")
        self.assertGreaterEqual(r_reset.get_json()["revoked_sessions"], 1)

        # 6. Old session is now revoked (401) and new password login works (200)
        self.assertEqual(self.client.get("/api/auth/session", headers=headers).status_code, 401)
        r_new_login = self.client.post("/api/auth/login", json={"email": self.email, "password": "NewPassword123"})
        self.assertEqual(r_new_login.status_code, 200)

    def test_02_forgot_password_unknown_email_no_enumeration(self):
        r = self.client.post("/api/auth/forgot-password", json={"email": "nonexistent_xyz_999@verifymesh.io"})
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.get_json()["success"])

    def test_03_three_step_verify_reset_code_then_set_password(self):
        user, err = db.find_or_create_google_user(self.email, "Three Step User")
        self.assertIsNone(err)
        self.user_id = user["id"]

        captured = {}
        def fake_send(recipient_email, recipient_name, code):
            captured["code"] = code
            return True

        with patch("backend.auth_routes.send_password_reset_email", side_effect=fake_send):
            r_forgot = self.client.post("/api/auth/forgot-password", json={"email": self.email})
        self.assertEqual(r_forgot.status_code, 200)

        # Wrong code fails
        r_bad = self.client.post("/api/auth/verify-reset-code", json={"email": self.email, "code": "000000"})
        self.assertEqual(r_bad.status_code, 400)

        # Valid code issues reset_token
        r_ver = self.client.post("/api/auth/verify-reset-code", json={"email": self.email, "code": captured["code"]})
        self.assertEqual(r_ver.status_code, 200)
        reset_token = r_ver.get_json().get("reset_token")
        self.assertTrue(reset_token)

        # Step 3 uses reset_token to set password
        r_reset = self.client.post(
            "/api/auth/reset-password",
            json={
                "reset_token": reset_token,
                "new_password": "Step3Password1",
                "confirm_password": "Step3Password1",
            },
        )
        self.assertEqual(r_reset.status_code, 200)
        self.assertEqual(r_reset.get_json()["auth_provider"], "BOTH")
        self.assertEqual(
            self.client.post("/api/auth/login", json={"email": self.email, "password": "Step3Password1"}).status_code,
            200,
        )


if __name__ == "__main__":
    unittest.main()
