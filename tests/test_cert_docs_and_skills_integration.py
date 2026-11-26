"""
VerifyMesh — Certificate Document Uploads, Skills Integration & Cross-Dashboard Consistency Tests
Covers:
  - Certificate document uploads (PDF, JPEG, PNG), URL-only, both, magic-byte validation,
    oversize rejection, misleading extension/MIME rejection, IDOR protection, RBAC,
    resubmission/replacement, and Workforce Officer / Platform Admin governance visibility.
  - Skills catalogue, agent_skills (SELF_DECLARED vs verified), agent_categories,
    duplicate prevention, task_skills sync, rule-based advisory matching, and
    deterministic eligibility preservation.
"""

import io
import uuid
import unittest
from backend.app import create_app
from backend.auth_routes import generate_auth_token
from backend.config import Config
from backend.db import get_mysql_connection

MINIMAL_PDF = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n"
MINIMAL_PNG = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0\x00\x00\x03\x01\x01\x00\xc9\xfe\x92\xef\x00\x00\x00\x00IEND\xaeB`\x82"
MINIMAL_JPG = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xff\xd9"


class TestCertDocsAndSkillsIntegration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = create_app()
        cls.client = cls.app.test_client()
        cls.created_cert_ids = []
        cls.created_task_ids = []
        cls.created_skill_ids = []
        cls.temp_user_ids = []
        cls.orig_agent_skills = []
        cls.orig_agent_categories = []

        conn = get_mysql_connection()
        if not conn:
            raise RuntimeError("MySQL connection required for integration tests")
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT user_id, role FROM users")
                users = cur.fetchall()
                agents = [u for u in users if u["role"] in ("AGENT", "Agent")]
                officers = [u for u in users if u["role"] in ("WORKFORCE_OFFICER", "Workforce Officer")]
                padmins = [u for u in users if u["role"] in ("PLATFORM_ADMIN", "Platform Administrator")]

                if not agents or not officers or not padmins:
                    raise RuntimeError("Required seeded roles (AGENT, WORKFORCE_OFFICER, PLATFORM_ADMIN) not found")

                cls.agent1_user_id = agents[0]["user_id"]
                cls.officer_user_id = officers[0]["user_id"]
                cls.padmin_user_id = padmins[0]["user_id"]

                # Ensure a second agent exists for IDOR tests
                if len(agents) > 1:
                    cls.agent2_user_id = agents[1]["user_id"]
                else:
                    temp_email = f"idor_test_{uuid.uuid4().hex[:8]}@example.com"
                    cur.execute(
                        "INSERT INTO users (full_name, email, password_hash, role, status) VALUES (%s, %s, %s, 'AGENT', 'ACTIVE')",
                        ("IDOR Test Agent", temp_email, "pbkdf2:sha256:dummy"),
                    )
                    cls.agent2_user_id = cur.lastrowid
                    cls.temp_user_ids.append(cls.agent2_user_id)
                    cur.execute("INSERT INTO agents (user_id, status) VALUES (%s, 'ACTIVE')", (cls.agent2_user_id,))
                    conn.commit()

                # Backup agent1 skills & categories
                cur.execute("SELECT agent_id FROM agents WHERE user_id = %s", (cls.agent1_user_id,))
                cls.agent1_id = cur.fetchone()["agent_id"]
                cur.execute("SELECT skill_id, skill_score, proficiency_level, evidence_status, notes FROM agent_skills WHERE agent_id = %s", (cls.agent1_id,))
                cls.orig_agent_skills = cur.fetchall()
                cur.execute("SELECT category_id FROM agent_categories WHERE agent_id = %s", (cls.agent1_id,))
                cls.orig_agent_categories = [r["category_id"] for r in cur.fetchall()]
        finally:
            conn.close()

        cls.agent1_headers = {"Authorization": f"Bearer {generate_auth_token(cls.agent1_user_id, 'AGENT')}"}
        cls.agent2_headers = {"Authorization": f"Bearer {generate_auth_token(cls.agent2_user_id, 'AGENT')}"}
        cls.officer_headers = {"Authorization": f"Bearer {generate_auth_token(cls.officer_user_id, 'WORKFORCE_OFFICER')}"}
        cls.padmin_headers = {"Authorization": f"Bearer {generate_auth_token(cls.padmin_user_id, 'PLATFORM_ADMIN')}"}

    @classmethod
    def tearDownClass(cls):
        from backend.file_security import delete_certificate_file
        conn = get_mysql_connection()
        if not conn:
            return
        try:
            with conn.cursor() as cur:
                for cid in cls.created_cert_ids:
                    cur.execute("SELECT document_storage_key FROM agent_certifications WHERE agent_certification_id = %s", (cid,))
                    row = cur.fetchone()
                    if row and row.get("document_storage_key"):
                        delete_certificate_file(row["document_storage_key"])
                    cur.execute("DELETE FROM agent_certifications WHERE agent_certification_id = %s", (cid,))
                for tid in cls.created_task_ids:
                    cur.execute("DELETE FROM tasks WHERE task_id = %s", (tid,))
                # Restore agent1 skills & categories
                cur.execute("DELETE FROM agent_skills WHERE agent_id = %s", (cls.agent1_id,))
                for sk in cls.orig_agent_skills:
                    cur.execute(
                        "INSERT INTO agent_skills (agent_id, skill_id, skill_score, proficiency_level, evidence_status, notes) VALUES (%s, %s, %s, %s, %s, %s)",
                        (cls.agent1_id, sk["skill_id"], sk["skill_score"], sk["proficiency_level"], sk["evidence_status"], sk["notes"]),
                    )
                cur.execute("DELETE FROM agent_categories WHERE agent_id = %s", (cls.agent1_id,))
                for cat_id in cls.orig_agent_categories:
                    cur.execute("INSERT INTO agent_categories (agent_id, category_id) VALUES (%s, %s)", (cls.agent1_id, cat_id))
                for sid in cls.created_skill_ids:
                    cur.execute("DELETE FROM skills WHERE skill_id = %s", (sid,))
                for uid in cls.temp_user_ids:
                    cur.execute("DELETE FROM users WHERE user_id = %s", (uid,))
                conn.commit()
        finally:
            conn.close()

    # -------------------------------------------------------------------------
    # A. CERTIFICATE UPLOAD & SECURITY TESTS
    # -------------------------------------------------------------------------

    def test_01_submit_cert_url_only(self):
        cert_num = f"TEST-URL-{uuid.uuid4().hex[:8]}"
        r = self.client.post(
            "/api/competency/certifications",
            headers=self.agent1_headers,
            json={
                "certification_name": "HubSpot Sales Cert",
                "issuing_organization": "HubSpot",
                "certificate_number": cert_num,
                "credential_url": "https://verify.example.com/123",
                "issue_date": "2025-01-10",
            },
        )
        self.assertEqual(r.status_code, 201, r.get_json())
        data = r.get_json()["data"]
        self.created_cert_ids.append(data["agent_certification_id"])
        self.assertEqual(data["status"], "PENDING")
        self.assertFalse(data["has_document"])

    def test_02_submit_cert_pdf_without_url(self):
        cert_num = f"TEST-PDF-{uuid.uuid4().hex[:8]}"
        r = self.client.post(
            "/api/competency/certifications",
            headers=self.agent1_headers,
            data={
                "certification_name": "Customer Support Diploma",
                "issuing_organization": "Local Institute",
                "certificate_number": cert_num,
                "credential_url": "",
                "issue_date": "2025-02-01",
                "document": (io.BytesIO(MINIMAL_PDF), "diploma.pdf", "application/pdf"),
            },
            content_type="multipart/form-data",
        )
        self.assertEqual(r.status_code, 201, r.get_json())
        data = r.get_json()["data"]
        self.created_cert_ids.append(data["agent_certification_id"])
        self.assertEqual(data["status"], "PENDING")
        self.assertTrue(data["has_document"])

    def test_03_submit_cert_png_and_jpg_with_both(self):
        cert_num_png = f"TEST-PNG-{uuid.uuid4().hex[:8]}"
        r1 = self.client.post(
            "/api/competency/certifications",
            headers=self.agent1_headers,
            data={
                "certification_name": "PNG Certificate",
                "issuing_organization": "Academy",
                "certificate_number": cert_num_png,
                "issue_date": "2025-02-05",
                "document": (io.BytesIO(MINIMAL_PNG), "cert.png", "image/png"),
            },
            content_type="multipart/form-data",
        )
        self.assertEqual(r1.status_code, 201, r1.get_json())
        self.created_cert_ids.append(r1.get_json()["data"]["agent_certification_id"])

        cert_num_jpg = f"TEST-JPG-{uuid.uuid4().hex[:8]}"
        r2 = self.client.post(
            "/api/competency/certifications",
            headers=self.agent1_headers,
            data={
                "certification_name": "JPG + URL Certificate",
                "issuing_organization": "Academy",
                "certificate_number": cert_num_jpg,
                "credential_url": "https://verify.example.com/jpg",
                "issue_date": "2025-02-06",
                "document": (io.BytesIO(MINIMAL_JPG), "cert.jpg", "image/jpeg"),
            },
            content_type="multipart/form-data",
        )
        self.assertEqual(r2.status_code, 201, r2.get_json())
        self.created_cert_ids.append(r2.get_json()["data"]["agent_certification_id"])

    def test_04_reject_unsupported_oversize_and_misleading_files(self):
        # Unsupported extension
        r_ext = self.client.post(
            "/api/competency/certifications",
            headers=self.agent1_headers,
            data={
                "certification_name": "Bad Ext",
                "certificate_number": f"BAD-EXT-{uuid.uuid4().hex[:6]}",
                "issue_date": "2025-02-01",
                "document": (io.BytesIO(b"<script>alert(1)</script>"), "evil.html", "text/html"),
            },
            content_type="multipart/form-data",
        )
        self.assertEqual(r_ext.status_code, 400)

        # Misleading extension (.pdf containing HTML)
        r_spoof = self.client.post(
            "/api/competency/certifications",
            headers=self.agent1_headers,
            data={
                "certification_name": "Spoof PDF",
                "certificate_number": f"BAD-SPOOF-{uuid.uuid4().hex[:6]}",
                "issue_date": "2025-02-01",
                "document": (io.BytesIO(b"<html>not a pdf</html>"), "fake.pdf", "application/pdf"),
            },
            content_type="multipart/form-data",
        )
        self.assertEqual(r_spoof.status_code, 400)

        # Oversized file
        oversize = b"%PDF-1.4\n" + (b"A" * (Config.CERT_MAX_FILE_SIZE_BYTES + 100))
        r_big = self.client.post(
            "/api/competency/certifications",
            headers=self.agent1_headers,
            data={
                "certification_name": "Big PDF",
                "certificate_number": f"BAD-BIG-{uuid.uuid4().hex[:6]}",
                "issue_date": "2025-02-01",
                "document": (io.BytesIO(oversize), "huge.pdf", "application/pdf"),
            },
            content_type="multipart/form-data",
        )
        self.assertEqual(r_big.status_code, 400)

    def test_05_document_idor_rbac_and_verification_lifecycle(self):
        cert_num = f"TEST-LIFE-{uuid.uuid4().hex[:8]}"
        r_sub = self.client.post(
            "/api/competency/certifications",
            headers=self.agent1_headers,
            data={
                "certification_name": "Lifecycle Cert",
                "issuing_organization": "VerifyOrg",
                "certificate_number": cert_num,
                "issue_date": "2025-02-10",
                "document": (io.BytesIO(MINIMAL_PDF), "../traversal/evidence.pdf", "application/pdf"),
            },
            content_type="multipart/form-data",
        )
        self.assertEqual(r_sub.status_code, 201, r_sub.get_json())
        cert_id = r_sub.get_json()["data"]["agent_certification_id"]
        self.created_cert_ids.append(cert_id)

        # Unauthenticated blocked
        self.assertEqual(self.client.get(f"/api/competency/certifications/{cert_id}/document").status_code, 401)
        # IDOR: Agent 2 blocked from Agent 1's document
        self.assertEqual(self.client.get(f"/api/competency/certifications/{cert_id}/document", headers=self.agent2_headers).status_code, 403)
        # Agent 1 can view own document with nosniff
        r_own = self.client.get(f"/api/competency/certifications/{cert_id}/document", headers=self.agent1_headers)
        self.assertEqual(r_own.status_code, 200)
        self.assertEqual(r_own.headers.get("X-Content-Type-Options"), "nosniff")
        r_own.close()

        # Workforce Officer sees pending credential with has_document=True and can inspect
        r_queue = self.client.get("/api/admin/verifications", headers=self.officer_headers)
        self.assertEqual(r_queue.status_code, 200)
        pending_certs = r_queue.get_json()["data"]["certifications"]
        matched = [c for c in pending_certs if c["agent_certification_id"] == cert_id]
        self.assertEqual(len(matched), 1)
        self.assertTrue(matched[0]["has_document"])
        self.assertNotIn("document_storage_key", matched[0])

        r_officer_doc = self.client.get(f"/api/admin/verifications/certifications/{cert_id}/document", headers=self.officer_headers)
        self.assertEqual(r_officer_doc.status_code, 200)
        self.assertEqual(r_officer_doc.headers.get("X-Content-Type-Options"), "nosniff")
        r_officer_doc.close()

        # Rejection requires reason
        r_rej_no_reason = self.client.post(
            f"/api/admin/verifications/certifications/{cert_id}/review",
            headers=self.officer_headers,
            json={"decision": "REJECTED"},
        )
        self.assertEqual(r_rej_no_reason.status_code, 400)

        # Reject with reason
        r_rej = self.client.post(
            f"/api/admin/verifications/certifications/{cert_id}/review",
            headers=self.officer_headers,
            json={"decision": "REJECTED", "rejection_reason": "Blurry scan"},
        )
        self.assertEqual(r_rej.status_code, 200)

        # Agent resubmits with replacement PNG
        r_resub = self.client.put(
            f"/api/competency/certifications/{cert_id}",
            headers=self.agent1_headers,
            data={
                "certificate_number": cert_num,
                "issuing_organization": "VerifyOrg",
                "issue_date": "2025-02-10",
                "document": (io.BytesIO(MINIMAL_PNG), "clear_scan.png", "image/png"),
            },
            content_type="multipart/form-data",
        )
        self.assertEqual(r_resub.status_code, 200, r_resub.get_json())
        self.assertEqual(r_resub.get_json()["data"]["status"], "PENDING")

        # Workforce Officer approves
        r_app = self.client.post(
            f"/api/admin/verifications/certifications/{cert_id}/review",
            headers=self.officer_headers,
            json={"decision": "VERIFIED"},
        )
        self.assertEqual(r_app.status_code, 200)

        # Platform Admin sees credential governance stats & history
        r_gov = self.client.get("/api/platform-admin/credentials/governance", headers=self.padmin_headers)
        self.assertEqual(r_gov.status_code, 200)
        gov_data = r_gov.get_json()["data"]
        self.assertGreaterEqual(gov_data["summary"]["verified_count"], 1)
        self.assertGreaterEqual(gov_data["summary"]["with_document_count"], 1)

    # -------------------------------------------------------------------------
    # B. SKILLS & CATEGORIES INTEGRATION TESTS
    # -------------------------------------------------------------------------

    def test_06_skills_catalogue_agent_profile_and_task_matching(self):
        # 1. Agent fetches skills catalogue
        r_cat = self.client.get("/api/competency/skills-catalogue", headers=self.agent1_headers)
        self.assertEqual(r_cat.status_code, 200)
        cat_data = r_cat.get_json()["data"]
        self.assertGreater(len(cat_data["skills"]), 0)
        self.assertGreater(len(cat_data["categories"]), 0)

        first_skill = cat_data["skills"][0]
        first_cat_id = first_skill["category_id"]

        # 2. Add skill to Agent 1 profile (SELF_DECLARED, not auto-verified)
        r_add = self.client.post(
            "/api/competency/profile/skills",
            headers=self.agent1_headers,
            json={"skill_id": first_skill["skill_id"], "proficiency_level": "ADVANCED"},
        )
        self.assertIn(r_add.status_code, (201, 400))  # 400 if already present
        if r_add.status_code == 201:
            skills_list = r_add.get_json()["data"]["skills"]
            added = [s for s in skills_list if s["skill_id"] == first_skill["skill_id"]][0]
            self.assertEqual(added["evidence_status"], "SELF_DECLARED")

        # Duplicate prevented
        r_dup = self.client.post(
            "/api/competency/profile/skills",
            headers=self.agent1_headers,
            json={"skill_id": first_skill["skill_id"], "proficiency_level": "ADVANCED"},
        )
        self.assertEqual(r_dup.status_code, 400)

        # 3. Update category specialisations
        r_cats = self.client.put(
            "/api/competency/profile/categories",
            headers=self.agent1_headers,
            json={"category_ids": [first_cat_id]},
        )
        self.assertEqual(r_cats.status_code, 200)
        self.assertEqual([c["category_id"] for c in r_cats.get_json()["data"]["categories"]], [first_cat_id])

        # 4. Workforce Officer inspects Agent 1 profile and sees skills + specialisations
        r_prof = self.client.get(f"/api/admin/agents/{self.agent1_id}/profile", headers=self.officer_headers)
        self.assertEqual(r_prof.status_code, 200)
        prof = r_prof.get_json()["data"]
        self.assertTrue(any(s["skill_id"] == first_skill["skill_id"] for s in prof["declared_skills"]))
        self.assertTrue(any(c["category_id"] == first_cat_id for c in prof["specialisations"]))

        # 5. Create task with descriptive skill tags + high experience requirement (to prove tags != eligibility)
        r_task = self.client.post(
            "/api/admin/tasks",
            headers=self.officer_headers,
            json={
                "task_name": f"Skills Match Test Task {uuid.uuid4().hex[:6]}",
                "category_id": first_cat_id,
                "description": "Testing rule-based skill matching without altering mandatory eligibility.",
                "required_skills": [first_skill["skill_name"]],
                "required_skill_ids": [first_skill["skill_id"]],
                "payment_type": "Fixed Budget",
                "fixed_budget": 15000,
                "application_deadline": "2027-12-31",
                "minimum_experience_months": 999,  # guarantees agent1 is ineligible
                "status": "ACTIVE",
            },
        )
        self.assertEqual(r_task.status_code, 201, r_task.get_json())
        task_id = r_task.get_json()["data"]["task_id"]
        self.created_task_ids.append(task_id)

        # Edit task preserves tags
        r_get_task = self.client.get(f"/api/admin/tasks/{task_id}", headers=self.officer_headers)
        self.assertEqual(r_get_task.status_code, 200)
        self.assertIn(first_skill["skill_id"], r_get_task.get_json()["data"]["required_skill_ids"])

        # Agent sees relevance_match > 0, yet is_eligible == False due to 999 months experience
        r_agent_tasks = self.client.get("/api/competency/tasks", headers=self.agent1_headers)
        self.assertEqual(r_agent_tasks.status_code, 200)
        tasks_payload = r_agent_tasks.get_json()
        matched_tasks = [t for t in tasks_payload.get("tasks", tasks_payload.get("data", [])) if t["task_id"] == task_id]
        self.assertEqual(len(matched_tasks), 1)
        t_obj = matched_tasks[0]
        self.assertGreater(t_obj["relevance_match"]["match_score"], 0)
        self.assertIn(first_skill["skill_name"], t_obj["relevance_match"]["matched_skills"])
        self.assertFalse(t_obj["is_eligible"])

        # 6. Platform Admin skills governance & catalogue CRUD
        r_pa_sk = self.client.post(
            "/api/platform-admin/skills",
            headers=self.padmin_headers,
            json={"skill_name": f"Temp Skill {uuid.uuid4().hex[:6]}", "category_id": first_cat_id},
        )
        self.assertEqual(r_pa_sk.status_code, 201, r_pa_sk.get_json())
        new_sid = r_pa_sk.get_json()["data"]["skill_id"]
        self.created_skill_ids.append(new_sid)

        r_pa_upd = self.client.put(
            f"/api/platform-admin/skills/{new_sid}",
            headers=self.padmin_headers,
            json={"is_active": False},
        )
        self.assertEqual(r_pa_upd.status_code, 200)

        # Remove skill from Agent 1 profile
        r_rem = self.client.delete(f"/api/competency/profile/skills/{first_skill['skill_id']}", headers=self.agent1_headers)
        self.assertEqual(r_rem.status_code, 200)

    def test_07_duplicate_document_sha256_fraud_detection(self):
        unique_pdf = b"%PDF-1.4\n%unique-fraud-check-" + uuid.uuid4().hex.encode("ascii") + b"\n%%EOF\n"
        cnum1 = f"TEST-DUP1-{uuid.uuid4().hex[:8]}"
        cnum2 = f"TEST-DUP2-{uuid.uuid4().hex[:8]}"

        # Agent 1 uploads unique PDF
        r1 = self.client.post(
            "/api/competency/certifications",
            headers=self.agent1_headers,
            data={
                "certification_name": "Sales & Product Certification",
                "issuing_organization": "Academy A",
                "certificate_number": cnum1,
                "issue_date": "2025-03-01",
                "document": (io.BytesIO(unique_pdf), "agent1_cert.pdf", "application/pdf"),
            },
            content_type="multipart/form-data",
        )
        self.assertEqual(r1.status_code, 201, r1.get_json())
        d1 = r1.get_json()["data"]
        cid1 = d1["agent_certification_id"]
        self.created_cert_ids.append(cid1)

        # Agent 2 uploads identical bytes under a different filename & cert number
        r2 = self.client.post(
            "/api/competency/certifications",
            headers=self.agent2_headers,
            data={
                "certification_name": "Sales & Product Certification",
                "issuing_organization": "Academy B",
                "certificate_number": cnum2,
                "issue_date": "2025-03-02",
                "document": (io.BytesIO(unique_pdf), "totally_different_name.pdf", "application/pdf"),
            },
            content_type="multipart/form-data",
        )
        self.assertEqual(r2.status_code, 201, r2.get_json())
        d2 = r2.get_json()["data"]
        cid2 = d2["agent_certification_id"]
        self.created_cert_ids.append(cid2)

        # Submitting agent sees normal PENDING status and no internal fraud flags
        self.assertEqual(d2["status"], "PENDING")
        self.assertNotIn("is_duplicate_document", d2)

        # Workforce Officer queue flags both submissions with duplicate matches
        r_queue = self.client.get("/api/admin/verifications", headers=self.officer_headers)
        self.assertEqual(r_queue.status_code, 200)
        pending = r_queue.get_json()["data"]["certifications"]
        row1 = next(c for c in pending if c["agent_certification_id"] == cid1)
        row2 = next(c for c in pending if c["agent_certification_id"] == cid2)
        self.assertTrue(row1["is_duplicate_document"])
        self.assertTrue(row2["is_duplicate_document"])
        self.assertGreaterEqual(row2["duplicate_match_count"], 1)
        self.assertTrue(any(m["agent_certification_id"] == cid1 for m in row2["duplicate_matches"]))
        self.assertIsNotNone(row2["document_sha256_short"])

        # Platform Admin credential governance reflects duplicate count & row flags
        r_gov = self.client.get("/api/platform-admin/credentials/governance", headers=self.padmin_headers)
        self.assertEqual(r_gov.status_code, 200)
        gov = r_gov.get_json()["data"]
        self.assertGreaterEqual(gov["summary"]["duplicate_flagged_count"], 2)
        gov_row2 = next(c for c in gov["recent_verifications"] if c["agent_certification_id"] == cid2)
        self.assertTrue(gov_row2["is_duplicate_document"])

        # Audit log recorded CERTIFICATION_DUPLICATE_DOCUMENT_DETECTED
        conn = get_mysql_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT COUNT(*) AS cnt FROM audit_logs WHERE action = 'CERTIFICATION_DUPLICATE_DOCUMENT_DETECTED' AND entity_id = %s",
                    (cid2,),
                )
                self.assertGreaterEqual(cur.fetchone()["cnt"], 1)
        finally:
            conn.close()


if __name__ == "__main__":
    unittest.main()
