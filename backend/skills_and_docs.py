"""
VerifyMesh — Skills, Categories & Certificate Document Governance Services
=========================================================================

Database-backed services for:
1. Central `skills` catalogue (CRUD + active/inactive governance).
2. `agent_skills` and `agent_categories` profile management (strictly
   distinguishing self-declared skills from evidence-supported and
   assessment-verified competencies).
3. `task_skills` relational mapping and transparent rule-based task matching
   (advisory relevance only; never overrides deterministic eligibility).
4. Certificate document upload/resubmission/RBAC retrieval and Platform Admin
   credential & skills governance aggregates.
"""

from datetime import datetime
from backend.db import get_mysql_connection, serialize_sql_row, log_audit_event
from backend.file_security import delete_certificate_file

VALID_PROFICIENCY_LEVELS = ("BEGINNER", "INTERMEDIATE", "ADVANCED", "EXPERT")


# =============================================================================
# 1. SKILLS CATALOGUE
# =============================================================================

def get_skills_catalogue(include_inactive=False, category_id=None, search=None):
    conn = get_mysql_connection()
    if not conn:
        return []
    try:
        with conn.cursor() as cur:
            conditions = []
            params = []
            if not include_inactive:
                conditions.append("s.is_active = 1")
            if category_id:
                conditions.append("s.category_id = %s")
                params.append(int(category_id))
            if search:
                conditions.append("(LOWER(s.skill_name) LIKE %s OR LOWER(COALESCE(s.description, '')) LIKE %s)")
                q = f"%{search.strip().lower()}%"
                params.extend([q, q])

            where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""
            cur.execute(
                f"""
                SELECT
                    s.skill_id,
                    s.category_id,
                    c.category_name,
                    s.skill_name,
                    s.description,
                    s.is_active,
                    s.created_at,
                    s.updated_at,
                    (SELECT COUNT(*) FROM agent_skills ags WHERE ags.skill_id = s.skill_id) AS agent_count,
                    (SELECT COUNT(*) FROM task_skills ts WHERE ts.skill_id = s.skill_id) AS task_count
                FROM skills s
                JOIN categories c ON s.category_id = c.category_id
                {where_clause}
                ORDER BY c.category_name ASC, s.skill_name ASC
                """,
                tuple(params),
            )
            rows = []
            for r in cur.fetchall():
                item = serialize_sql_row(r)
                item["is_active"] = bool(item.get("is_active", 1))
                rows.append(item)
            return rows
    finally:
        conn.close()


def create_skill_catalogue_entry(admin_user_id, data):
    skill_name = str(data.get("skill_name") or "").strip()
    description = str(data.get("description") or "").strip() or None
    category_id = data.get("category_id")
    is_active = 1 if data.get("is_active", True) else 0

    if not skill_name or len(skill_name) < 2:
        raise ValueError("Skill name must be at least 2 characters.")
    if len(skill_name) > 100:
        raise ValueError("Skill name cannot exceed 100 characters.")
    if not category_id:
        raise ValueError("Category is required.")

    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable")
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT category_id, category_name FROM categories WHERE category_id = %s", (int(category_id),))
            cat = cur.fetchone()
            if not cat:
                raise ValueError("Selected category does not exist.")

            cur.execute(
                "SELECT skill_id FROM skills WHERE LOWER(skill_name) = LOWER(%s)",
                (skill_name,),
            )
            if cur.fetchone():
                raise ValueError(f"A skill named '{skill_name}' already exists in the catalogue.")

            cur.execute(
                """
                INSERT INTO skills (category_id, skill_name, description, is_active)
                VALUES (%s, %s, %s, %s)
                """,
                (int(category_id), skill_name, description, is_active),
            )
            new_id = cur.lastrowid
            log_audit_event(
                admin_user_id,
                "SKILL_CATALOGUE_CREATED",
                "skills",
                new_id,
                f"Created skill '{skill_name}' in category '{cat['category_name']}'",
                cursor=cur,
            )
            conn.commit()
            return {
                "skill_id": new_id,
                "category_id": int(category_id),
                "category_name": cat["category_name"],
                "skill_name": skill_name,
                "description": description,
                "is_active": bool(is_active),
            }
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def update_skill_catalogue_entry(admin_user_id, skill_id, data):
    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable")
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM skills WHERE skill_id = %s", (int(skill_id),))
            existing = cur.fetchone()
            if not existing:
                raise ValueError("Skill not found.")

            skill_name = str(data.get("skill_name", existing["skill_name"])).strip()
            if not skill_name or len(skill_name) < 2:
                raise ValueError("Skill name must be at least 2 characters.")
            category_id = int(data.get("category_id", existing["category_id"]))
            description = (
                str(data.get("description")).strip() or None
                if "description" in data and data.get("description") is not None
                else existing.get("description")
            )
            is_active = 1 if data.get("is_active", existing.get("is_active", 1)) else 0

            cur.execute("SELECT category_id FROM categories WHERE category_id = %s", (category_id,))
            if not cur.fetchone():
                raise ValueError("Selected category does not exist.")

            cur.execute(
                "SELECT skill_id FROM skills WHERE LOWER(skill_name) = LOWER(%s) AND skill_id != %s",
                (skill_name, int(skill_id)),
            )
            if cur.fetchone():
                raise ValueError(f"Another skill named '{skill_name}' already exists.")

            cur.execute(
                """
                UPDATE skills
                SET category_id = %s,
                    skill_name = %s,
                    description = %s,
                    is_active = %s
                WHERE skill_id = %s
                """,
                (category_id, skill_name, description, is_active, int(skill_id)),
            )
            log_audit_event(
                admin_user_id,
                "SKILL_CATALOGUE_UPDATED",
                "skills",
                int(skill_id),
                f"Updated skill '{skill_name}' (active={bool(is_active)})",
                cursor=cur,
            )
            conn.commit()
            return True
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


# =============================================================================
# 2. AGENT SKILLS & CATEGORY SPECIALISATIONS
# =============================================================================

def _resolve_agent_id(cur, user_id=None, agent_id=None):
    if agent_id is not None:
        cur.execute("SELECT agent_id, user_id FROM agents WHERE agent_id = %s", (int(agent_id),))
    else:
        cur.execute("SELECT agent_id, user_id FROM agents WHERE user_id = %s", (int(user_id),))
    row = cur.fetchone()
    if not row:
        raise ValueError("Agent profile not found.")
    return row["agent_id"], row["user_id"]


def get_agent_skills_and_categories(user_id=None, agent_id=None):
    conn = get_mysql_connection()
    if not conn:
        return {"skills": [], "categories": [], "available_categories": []}
    try:
        with conn.cursor() as cur:
            ag_id, ag_user_id = _resolve_agent_id(cur, user_id=user_id, agent_id=agent_id)

            # Determine verified cert categories & passed assessment topic categories
            cur.execute(
                """
                SELECT DISTINCT c.category_id
                FROM agent_certifications ac
                JOIN certifications c ON ac.certification_id = c.certification_id
                WHERE ac.agent_id = %s
                  AND ac.status IN ('VERIFIED', 'ACTIVE')
                  AND (ac.expiry_date IS NULL OR ac.expiry_date >= CURDATE())
                """,
                (ag_id,),
            )
            verified_cert_cats = {r["category_id"] for r in cur.fetchall()}

            cur.execute(
                """
                SELECT DISTINCT top.category_id
                FROM agent_topic_results atr
                JOIN assessment_topics top ON atr.topic_id = top.topic_id
                WHERE atr.agent_id = %s AND atr.passed = 1
                """,
                (ag_id,),
            )
            passed_topic_cats = {r["category_id"] for r in cur.fetchall() if r["category_id"] is not None}

            cur.execute(
                """
                SELECT
                    ags.agent_id,
                    ags.skill_id,
                    s.skill_name,
                    s.description,
                    s.category_id,
                    c.category_name,
                    s.is_active,
                    ags.skill_score,
                    ags.proficiency_level,
                    ags.evidence_status,
                    ags.notes,
                    ags.assessed_at,
                    ags.created_at,
                    ags.updated_at
                FROM agent_skills ags
                JOIN skills s ON ags.skill_id = s.skill_id
                JOIN categories c ON s.category_id = c.category_id
                WHERE ags.agent_id = %s
                ORDER BY c.category_name ASC, s.skill_name ASC
                """,
                (ag_id,),
            )
            skills = []
            for r in cur.fetchall():
                item = serialize_sql_row(r)
                cat_id = item.get("category_id")
                # Never auto-upgrade self-declared skills to ASSESSMENT_VERIFIED unless
                # there is real category evidence/assessment backing; keep clear distinction.
                item["is_self_declared"] = True
                item["has_category_certification"] = cat_id in verified_cert_cats
                item["has_category_assessment_pass"] = cat_id in passed_topic_cats
                item["skill_score"] = float(item["skill_score"]) if item.get("skill_score") is not None else 0.0
                skills.append(item)

            cur.execute(
                """
                SELECT
                    ac.agent_id,
                    ac.category_id,
                    c.category_name,
                    c.description,
                    ac.joined_at
                FROM agent_categories ac
                JOIN categories c ON ac.category_id = c.category_id
                WHERE ac.agent_id = %s
                ORDER BY c.category_name ASC
                """,
                (ag_id,),
            )
            categories = [serialize_sql_row(r) for r in cur.fetchall()]

            cur.execute("SELECT category_id, category_name, description FROM categories ORDER BY category_name ASC")
            available_categories = [serialize_sql_row(r) for r in cur.fetchall()]

            return {
                "agent_id": ag_id,
                "user_id": ag_user_id,
                "skills": skills,
                "categories": categories,
                "available_categories": available_categories,
            }
    finally:
        conn.close()


def add_agent_skill(user_id, skill_id, proficiency_level="INTERMEDIATE", notes=None):
    prof = str(proficiency_level or "INTERMEDIATE").strip().upper()
    if prof not in VALID_PROFICIENCY_LEVELS:
        raise ValueError(f"Proficiency level must be one of: {', '.join(VALID_PROFICIENCY_LEVELS)}")
    clean_notes = str(notes).strip()[:255] if notes else None

    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable")
    try:
        with conn.cursor() as cur:
            ag_id, _ = _resolve_agent_id(cur, user_id=user_id)
            cur.execute(
                "SELECT skill_id, skill_name, category_id, is_active FROM skills WHERE skill_id = %s",
                (int(skill_id),),
            )
            skill = cur.fetchone()
            if not skill:
                raise ValueError("Selected skill does not exist in the catalogue.")
            if not skill.get("is_active", 1):
                raise ValueError("Selected skill is currently inactive in the catalogue.")

            cur.execute(
                "SELECT skill_id FROM agent_skills WHERE agent_id = %s AND skill_id = %s",
                (ag_id, int(skill_id)),
            )
            if cur.fetchone():
                raise ValueError(f"Skill '{skill['skill_name']}' is already in your profile.")

            # Always record as SELF_DECLARED with skill_score=0.00 (never auto-verified)
            cur.execute(
                """
                INSERT INTO agent_skills
                (agent_id, skill_id, skill_score, proficiency_level, evidence_status, notes, assessed_at)
                VALUES (%s, %s, 0.00, %s, 'SELF_DECLARED', %s, NOW())
                """,
                (ag_id, int(skill_id), prof, clean_notes),
            )
            log_audit_event(
                user_id,
                "AGENT_SKILL_ADDED",
                "agent_skills",
                int(skill_id),
                f"Agent added self-declared skill '{skill['skill_name']}' ({prof})",
                cursor=cur,
            )
            conn.commit()
            return True
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def remove_agent_skill(user_id, skill_id):
    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable")
    try:
        with conn.cursor() as cur:
            ag_id, _ = _resolve_agent_id(cur, user_id=user_id)
            cur.execute(
                """
                SELECT ags.skill_id, s.skill_name
                FROM agent_skills ags
                JOIN skills s ON ags.skill_id = s.skill_id
                WHERE ags.agent_id = %s AND ags.skill_id = %s
                """,
                (ag_id, int(skill_id)),
            )
            row = cur.fetchone()
            if not row:
                raise ValueError("Skill is not assigned to your profile.")

            cur.execute(
                "DELETE FROM agent_skills WHERE agent_id = %s AND skill_id = %s",
                (ag_id, int(skill_id)),
            )
            log_audit_event(
                user_id,
                "AGENT_SKILL_REMOVED",
                "agent_skills",
                int(skill_id),
                f"Agent removed skill '{row['skill_name']}' from profile",
                cursor=cur,
            )
            conn.commit()
            return True
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def set_agent_categories(user_id, category_ids):
    if not isinstance(category_ids, list):
        raise ValueError("category_ids must be a list.")
    clean_ids = sorted({int(cid) for cid in category_ids if str(cid).strip().isdigit()})

    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable")
    try:
        with conn.cursor() as cur:
            ag_id, _ = _resolve_agent_id(cur, user_id=user_id)
            if clean_ids:
                placeholders = ", ".join(["%s"] * len(clean_ids))
                cur.execute(
                    f"SELECT category_id, category_name FROM categories WHERE category_id IN ({placeholders})",
                    tuple(clean_ids),
                )
                valid_rows = cur.fetchall()
                if len(valid_rows) != len(clean_ids):
                    raise ValueError("One or more selected categories do not exist.")
                cat_names = [r["category_name"] for r in valid_rows]
            else:
                cat_names = []

            cur.execute("DELETE FROM agent_categories WHERE agent_id = %s", (ag_id,))
            if clean_ids:
                cur.executemany(
                    "INSERT INTO agent_categories (agent_id, category_id, joined_at) VALUES (%s, %s, NOW())",
                    [(ag_id, cid) for cid in clean_ids],
                )

            log_audit_event(
                user_id,
                "AGENT_CATEGORIES_UPDATED",
                "agent_categories",
                ag_id,
                f"Updated agent specialisations: {', '.join(cat_names) if cat_names else 'None'}",
                cursor=cur,
            )
            conn.commit()
            return True
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


# =============================================================================
# 3. TASK SKILLS & RULE-BASED MATCHING
# =============================================================================

def sync_task_skills(cur, task_id, skill_ids=None, mandatory_skill_ids=None, required_skills_text=None, actor_user_id=None):
    """
    Synchronize `task_skills` join table with `skills` catalogue while keeping
    `tasks.required_skills` text consistent for backward compatibility.
    """
    cur.execute("DELETE FROM task_skills WHERE task_id = %s", (int(task_id),))

    chosen_ids = []
    if skill_ids:
        for sid in skill_ids:
            if str(sid).strip().isdigit():
                val = int(sid)
                if val not in chosen_ids:
                    chosen_ids.append(val)

    mandatory_set = set()
    if mandatory_skill_ids:
        for sid in mandatory_skill_ids:
            if str(sid).strip().isdigit():
                val = int(sid)
                mandatory_set.add(val)
                if val not in chosen_ids:
                    chosen_ids.append(val)

    # If caller only passed required_skills_text (legacy/custom names), match any exact catalogue names
    if not chosen_ids and required_skills_text:
        names = [n.strip().lower() for n in str(required_skills_text).split(",") if n.strip()]
        if names:
            placeholders = ", ".join(["%s"] * len(names))
            cur.execute(
                f"SELECT skill_id FROM skills WHERE LOWER(skill_name) IN ({placeholders})",
                tuple(names),
            )
            chosen_ids = [r["skill_id"] for r in cur.fetchall()]

    if chosen_ids:
        placeholders = ", ".join(["%s"] * len(chosen_ids))
        cur.execute(
            f"SELECT skill_id, skill_name FROM skills WHERE skill_id IN ({placeholders})",
            tuple(chosen_ids),
        )
        valid_skills = {r["skill_id"]: r["skill_name"] for r in cur.fetchall()}
        valid_ids = [sid for sid in chosen_ids if sid in valid_skills]

        if valid_ids:
            cur.executemany(
                "INSERT IGNORE INTO task_skills (task_id, skill_id, is_mandatory) VALUES (%s, %s, %s)",
                [(int(task_id), sid, 1 if sid in mandatory_set else 0) for sid in valid_ids],
            )
            # Merge catalogue names into required_skills text if text was empty
            if not required_skills_text:
                merged_text = ", ".join(valid_skills[sid] for sid in valid_ids)
                cur.execute(
                    "UPDATE tasks SET required_skills = %s WHERE task_id = %s",
                    (merged_text, int(task_id)),
                )

    if actor_user_id is not None and (skill_ids is not None or mandatory_skill_ids is not None):
        log_audit_event(
            actor_user_id,
            "TASK_SKILLS_UPDATED",
            "tasks",
            int(task_id),
            f"Updated task skills (catalogue_ids={chosen_ids}, mandatory_ids={sorted(mandatory_set)})",
            cursor=cur,
        )


def get_task_skills_map(cur, task_ids):
    if not task_ids:
        return {}
    placeholders = ", ".join(["%s"] * len(task_ids))
    cur.execute(
        f"""
        SELECT
            ts.task_id,
            ts.skill_id,
            ts.is_mandatory,
            s.skill_name,
            s.category_id,
            c.category_name
        FROM task_skills ts
        JOIN skills s ON ts.skill_id = s.skill_id
        JOIN categories c ON s.category_id = c.category_id
        WHERE ts.task_id IN ({placeholders})
        ORDER BY ts.is_mandatory DESC, s.skill_name ASC
        """,
        tuple(task_ids),
    )
    mapping = {}
    for r in cur.fetchall():
        item = serialize_sql_row(r)
        item["is_mandatory"] = bool(item.get("is_mandatory"))
        mapping.setdefault(r["task_id"], []).append(item)
    return mapping


def compute_rule_based_task_match(
    agent_category_ids,
    agent_skill_names_lower,
    agent_verified_cert_cats,
    agent_passed_topic_cats,
    task_category_id,
    task_category_name,
    task_skill_names,
):
    """
    Transparent, explainable rule-based relevance score (0-100) for advisory
    task discovery. Never overrides deterministic eligibility.
    """
    reasons = []
    score = 0

    category_matched = task_category_id in agent_category_ids
    if category_matched:
        score += 35
        reasons.append(f"Matches your {task_category_name} specialisation")

    task_skills_clean = [s.strip() for s in (task_skill_names or []) if s and s.strip()]
    matched_skills = [s for s in task_skills_clean if s.lower() in agent_skill_names_lower]

    if task_skills_clean:
        ratio = len(matched_skills) / len(task_skills_clean)
        skill_pts = round(ratio * 45)
        score += skill_pts
        if matched_skills:
            reasons.append(f"Matches {len(matched_skills)}/{len(task_skills_clean)} task skills ({', '.join(matched_skills[:3])})")
    elif category_matched:
        score += 20

    if task_category_id in agent_verified_cert_cats:
        score += 10
        reasons.append(f"Verified {task_category_name} certification on file")

    if task_category_id in agent_passed_topic_cats:
        score += 10
        reasons.append(f"Passed {task_category_name} assessment topic")

    score = min(100, score)
    if score >= 70:
        tier = "Strong Match"
    elif score >= 40:
        tier = "Relevant Match"
    elif score > 0:
        tier = "Partial Match"
    else:
        tier = "General Listing"

    return {
        "match_score": score,
        "match_tier": tier,
        "category_matched": category_matched,
        "matched_skills": matched_skills,
        "total_task_skills": len(task_skills_clean),
        "reasons": reasons,
    }


# =============================================================================
# 4. CERTIFICATE DOCUMENT RESUBMISSION, ACCESS & GOVERNANCE
# =============================================================================

def detect_and_log_duplicate_document(cur, user_id, cert_id, agent_id, doc_sha256):
    """
    Check if another agent already submitted a certificate document with the exact
    same SHA-256 fingerprint and log an internal fraud audit event if matched.
    Never exposes match details back to the submitting agent.
    """
    if not doc_sha256:
        return []
    cur.execute(
        """
        SELECT ac.agent_certification_id, ac.certificate_number, u.full_name AS agent_name
        FROM agent_certifications ac
        JOIN agents a ON ac.agent_id = a.agent_id
        JOIN users u ON a.user_id = u.user_id
        WHERE ac.document_sha256 = %s AND ac.agent_id != %s
        """,
        (doc_sha256, int(agent_id)),
    )
    matches = cur.fetchall()
    if matches:
        match_ids = ", ".join(str(m["agent_certification_id"]) for m in matches[:5])
        log_audit_event(
            user_id,
            "CERTIFICATION_DUPLICATE_DOCUMENT_DETECTED",
            "agent_certifications",
            int(cert_id),
            f"SHA-256 {doc_sha256[:12]}... matches {len(matches)} other-agent submission(s) (cert_id={match_ids})",
            cursor=cur,
        )
    return matches


def attach_duplicate_document_flags(cur, rows, sha_key="document_sha256", agent_id_key="agent_id"):
    """
    Bulk-check `rows` against all cross-agent submissions in `agent_certifications`
    sharing the same `document_sha256`, attaching fraud metadata and stripping raw digests.
    """
    if not rows:
        return rows

    digests = sorted({r.get(sha_key) for r in rows if r.get(sha_key)})
    by_digest = {}
    if digests:
        placeholders = ", ".join(["%s"] * len(digests))
        cur.execute(
            f"""
            SELECT
                ac.agent_certification_id,
                ac.agent_id,
                ac.certificate_number,
                ac.status,
                ac.document_sha256,
                u.full_name AS agent_name
            FROM agent_certifications ac
            JOIN agents a ON ac.agent_id = a.agent_id
            JOIN users u ON a.user_id = u.user_id
            WHERE ac.document_sha256 IN ({placeholders})
            """,
            tuple(digests),
        )
        for m in cur.fetchall():
            by_digest.setdefault(m["document_sha256"], []).append(m)

    for item in rows:
        digest = item.pop(sha_key, None)
        own_agent_id = item.get(agent_id_key)
        other_matches = [
            {
                "agent_certification_id": m["agent_certification_id"],
                "agent_name": m["agent_name"],
                "certificate_number": m["certificate_number"],
                "status": m["status"],
            }
            for m in by_digest.get(digest, [])
            if m["agent_id"] != own_agent_id
        ] if digest else []
        item["document_sha256_short"] = digest[:12] if digest else None
        item["is_duplicate_document"] = bool(other_matches)
        item["duplicate_match_count"] = len(other_matches)
        item["duplicate_matches"] = other_matches
    return rows


def resubmit_agent_certification(user_id, cert_id, cert_data, doc_meta=None, remove_document=False):
    """
    Controlled resubmission/update workflow for PENDING or REJECTED credentials.
    Preserves previous decision context in audit_logs and deletes replaced files
    from disk only after DB commit.
    """
    conn = get_mysql_connection()
    if not conn:
        raise RuntimeError("Database unavailable")

    old_key_to_delete = None
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    ac.agent_certification_id,
                    ac.agent_id,
                    ac.certification_id,
                    ac.certificate_number,
                    ac.issuing_organization,
                    ac.credential_url,
                    ac.issue_date,
                    ac.expiry_date,
                    ac.status,
                    ac.rejection_reason,
                    ac.document_storage_key
                FROM agent_certifications ac
                JOIN agents a ON ac.agent_id = a.agent_id
                WHERE ac.agent_certification_id = %s AND a.user_id = %s
                """,
                (int(cert_id), int(user_id)),
            )
            existing = cur.fetchone()
            if not existing:
                raise ValueError("Certification record not found or unauthorized.")

            curr_status = (existing.get("status") or "").upper()
            if curr_status in ("VERIFIED", "ACTIVE"):
                raise ValueError("Verified credentials cannot be modified directly.")

            cert_number = str(cert_data.get("certificate_number") or existing["certificate_number"]).strip()
            issuing_org = str(cert_data.get("issuing_organization") or existing["issuing_organization"] or "").strip()
            credential_url = str(
                cert_data.get("credential_url") if "credential_url" in cert_data else (existing.get("credential_url") or "")
            ).strip()
            issue_date = cert_data.get("issue_date") or str(existing["issue_date"])
            expiry_date = cert_data.get("expiry_date") if "expiry_date" in cert_data else (
                str(existing["expiry_date"]) if existing.get("expiry_date") else None
            )

            if not cert_number:
                raise ValueError("Certificate or Credential ID is required.")
            try:
                i_date = datetime.strptime(str(issue_date)[:10], "%Y-%m-%d").date()
                if i_date > datetime.now().date():
                    raise ValueError("Issue date cannot be in the future.")
            except ValueError as ve:
                raise ValueError(str(ve) if "future" in str(ve) else "Issue date must be in YYYY-MM-DD format.")

            if expiry_date:
                try:
                    e_date = datetime.strptime(str(expiry_date)[:10], "%Y-%m-%d").date()
                    if e_date <= i_date:
                        raise ValueError("Expiry date must be after issue date.")
                except ValueError as ve:
                    raise ValueError(str(ve) if "after" in str(ve) else "Expiry date must be in YYYY-MM-DD format.")

            cur.execute(
                "SELECT agent_certification_id FROM agent_certifications WHERE certificate_number = %s AND agent_certification_id != %s",
                (cert_number, int(cert_id)),
            )
            if cur.fetchone():
                raise ValueError(f"A certificate with credential number '{cert_number}' is already registered.")

            existing_key = existing.get("document_storage_key")
            if doc_meta:
                new_orig = doc_meta["original_name"]
                new_key = doc_meta["storage_key"]
                new_mime = doc_meta["mime_type"]
                new_size = doc_meta["size_bytes"]
                new_sha = doc_meta.get("sha256")
                doc_sql = """
                    document_original_name = %s,
                    document_storage_key = %s,
                    document_mime_type = %s,
                    document_size_bytes = %s,
                    document_sha256 = %s,
                    document_uploaded_at = NOW(),
                    document_uploaded_by = %s,
                """
                doc_params = [new_orig, new_key, new_mime, new_size, new_sha, int(user_id)]
                if existing_key:
                    old_key_to_delete = existing_key
                doc_audit = "CERTIFICATION_DOCUMENT_REPLACED" if existing_key else "CERTIFICATION_DOCUMENT_UPLOADED"
            elif remove_document:
                doc_sql = """
                    document_original_name = NULL,
                    document_storage_key = NULL,
                    document_mime_type = NULL,
                    document_size_bytes = NULL,
                    document_sha256 = NULL,
                    document_uploaded_at = NULL,
                    document_uploaded_by = NULL,
                """
                doc_params = []
                if existing_key:
                    old_key_to_delete = existing_key
                doc_audit = "CERTIFICATION_DOCUMENT_REMOVED" if existing_key else None
            else:
                doc_sql = ""
                doc_params = []
                doc_audit = None

            final_has_url = bool(credential_url)
            final_has_doc = bool(doc_meta) or (bool(existing_key) and not remove_document)
            if not final_has_url and not final_has_doc:
                raise ValueError("Provide either a verification URL or upload a supporting certificate document.")

            cur.execute(
                f"""
                UPDATE agent_certifications
                SET certificate_number = %s,
                    issuing_organization = %s,
                    credential_url = %s,
                    issue_date = %s,
                    expiry_date = %s,
                    {doc_sql}
                    status = 'PENDING',
                    rejection_reason = NULL,
                    reviewed_by = NULL,
                    reviewed_at = NULL,
                    updated_at = NOW()
                WHERE agent_certification_id = %s
                """,
                (
                    cert_number,
                    issuing_org or "Accredited Body",
                    credential_url or None,
                    str(issue_date)[:10],
                    str(expiry_date)[:10] if expiry_date else None,
                    *doc_params,
                    int(cert_id),
                ),
            )

            prev_note = f" (previous status: {curr_status})" if curr_status else ""
            log_audit_event(
                user_id,
                "CERTIFICATION_RESUBMITTED",
                "agent_certifications",
                int(cert_id),
                f"Resubmitted credential '{cert_number}' for verification{prev_note}",
                cursor=cur,
            )
            if doc_audit:
                log_audit_event(
                    user_id,
                    doc_audit,
                    "agent_certifications",
                    int(cert_id),
                    f"Certificate document action: {doc_audit}",
                    cursor=cur,
                )
            if doc_meta and doc_meta.get("sha256"):
                detect_and_log_duplicate_document(
                    cur, user_id, cert_id, existing["agent_id"], doc_meta["sha256"]
                )

            conn.commit()
            if old_key_to_delete:
                delete_certificate_file(old_key_to_delete)

            return {"agent_certification_id": int(cert_id), "status": "PENDING"}
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def get_certificate_document_record(cert_id):
    conn = get_mysql_connection()
    if not conn:
        return None
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    ac.agent_certification_id,
                    ac.agent_id,
                    a.user_id AS owner_user_id,
                    ac.document_original_name,
                    ac.document_storage_key,
                    ac.document_mime_type,
                    ac.document_size_bytes
                FROM agent_certifications ac
                JOIN agents a ON ac.agent_id = a.agent_id
                WHERE ac.agent_certification_id = %s
                """,
                (int(cert_id),),
            )
            return cur.fetchone()
    finally:
        conn.close()


def get_platform_admin_credential_governance(days=30):
    conn = get_mysql_connection()
    if not conn:
        return {"summary": {}, "recent_verifications": [], "activity_timeline": []}
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    COUNT(*) AS total_credentials,
                    SUM(CASE WHEN status = 'PENDING' THEN 1 ELSE 0 END) AS pending_count,
                    SUM(CASE WHEN status IN ('VERIFIED', 'ACTIVE') AND (expiry_date IS NULL OR expiry_date >= CURDATE()) THEN 1 ELSE 0 END) AS verified_count,
                    SUM(CASE WHEN status = 'REJECTED' THEN 1 ELSE 0 END) AS rejected_count,
                    SUM(CASE WHEN status = 'EXPIRED' OR (status IN ('VERIFIED', 'ACTIVE') AND expiry_date < CURDATE()) THEN 1 ELSE 0 END) AS expired_count,
                    SUM(CASE WHEN document_storage_key IS NOT NULL THEN 1 ELSE 0 END) AS with_document_count,
                    SUM(CASE WHEN credential_url IS NOT NULL AND credential_url != '' THEN 1 ELSE 0 END) AS with_url_count,
                    SUM(CASE WHEN document_storage_key IS NOT NULL AND credential_url IS NOT NULL AND credential_url != '' THEN 1 ELSE 0 END) AS with_both_count
                FROM agent_certifications
                """
            )
            raw = cur.fetchone() or {}
            summary = {k: int(v or 0) for k, v in raw.items()}

            cur.execute(
                """
                SELECT COUNT(*) AS cnt
                FROM agent_certifications ac
                WHERE ac.document_sha256 IS NOT NULL
                  AND EXISTS (
                      SELECT 1 FROM agent_certifications ac2
                      WHERE ac2.document_sha256 = ac.document_sha256
                        AND ac2.agent_id != ac.agent_id
                  )
                """
            )
            summary["duplicate_flagged_count"] = int((cur.fetchone() or {}).get("cnt") or 0)

            cur.execute(
                """
                SELECT
                    ac.agent_certification_id,
                    ac.agent_id,
                    ac.certificate_number,
                    COALESCE(c.certification_name, ac.issuing_organization, 'Certification') AS certification_name,
                    ac.issuing_organization,
                    ac.status,
                    ac.rejection_reason,
                    ac.reviewed_at,
                    ac.created_at,
                    (ac.document_storage_key IS NOT NULL) AS has_document,
                    ac.document_original_name,
                    ac.document_mime_type,
                    ac.document_size_bytes,
                    ac.document_sha256,
                    ac.document_uploaded_at,
                    (ac.credential_url IS NOT NULL AND ac.credential_url != '') AS has_url,
                    u.full_name AS agent_name,
                    u.email AS agent_email,
                    rev.full_name AS reviewer_name,
                    rev.role AS reviewer_role
                FROM agent_certifications ac
                JOIN agents a ON ac.agent_id = a.agent_id
                JOIN users u ON a.user_id = u.user_id
                LEFT JOIN certifications c ON ac.certification_id = c.certification_id
                LEFT JOIN users rev ON ac.reviewed_by = rev.user_id
                ORDER BY COALESCE(ac.reviewed_at, ac.created_at) DESC
                LIMIT 50
                """
            )
            recent = []
            for r in cur.fetchall():
                item = serialize_sql_row(r)
                item["has_document"] = bool(item.get("has_document"))
                item["has_url"] = bool(item.get("has_url"))
                recent.append(item)
            attach_duplicate_document_flags(cur, recent)

            cur.execute(
                """
                SELECT
                    DATE(created_at) AS activity_date,
                    action,
                    COUNT(*) AS event_count
                FROM audit_logs
                WHERE action IN (
                    'CERTIFICATION_SUBMITTED',
                    'CERTIFICATION_RESUBMITTED',
                    'CERTIFICATION_VERIFIED',
                    'CERTIFICATION_REJECTED',
                    'CERTIFICATION_DOCUMENT_UPLOADED',
                    'CERTIFICATION_DOCUMENT_REPLACED',
                    'CERTIFICATION_DOCUMENT_REMOVED',
                    'CERTIFICATION_DUPLICATE_DOCUMENT_DETECTED'
                )
                  AND created_at >= DATE_SUB(NOW(), INTERVAL %s DAY)
                GROUP BY DATE(created_at), action
                ORDER BY activity_date DESC
                """,
                (int(days),),
            )
            timeline = [serialize_sql_row(r) for r in cur.fetchall()]

            return {
                "summary": summary,
                "recent_verifications": recent,
                "activity_timeline": timeline,
            }
    finally:
        conn.close()


def get_platform_admin_skills_governance():
    conn = get_mysql_connection()
    if not conn:
        return {"summary": {}, "top_declared_skills": [], "category_distribution": []}
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    COUNT(*) AS total_skills,
                    SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS active_skills,
                    SUM(CASE WHEN is_active = 0 THEN 1 ELSE 0 END) AS inactive_skills
                FROM skills
                """
            )
            skill_stats = {k: int(v or 0) for k, v in (cur.fetchone() or {}).items()}

            cur.execute("SELECT COUNT(*) AS total_agents FROM agents WHERE status = 'ACTIVE'")
            total_agents = int((cur.fetchone() or {}).get("total_agents") or 0)

            cur.execute("SELECT COUNT(DISTINCT agent_id) AS cnt FROM agent_skills")
            agents_with_skills = int((cur.fetchone() or {}).get("cnt") or 0)

            cur.execute("SELECT COUNT(DISTINCT agent_id) AS cnt FROM agent_categories")
            agents_with_categories = int((cur.fetchone() or {}).get("cnt") or 0)

            cur.execute(
                """
                SELECT
                    s.skill_id,
                    s.skill_name,
                    c.category_name,
                    s.is_active,
                    COUNT(ags.agent_id) AS declared_agents
                FROM skills s
                JOIN categories c ON s.category_id = c.category_id
                LEFT JOIN agent_skills ags ON s.skill_id = ags.skill_id
                GROUP BY s.skill_id, s.skill_name, c.category_name, s.is_active
                ORDER BY declared_agents DESC, s.skill_name ASC
                """
            )
            top_skills = [serialize_sql_row(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT
                    c.category_id,
                    c.category_name,
                    COUNT(DISTINCT ac.agent_id) AS specialised_agents,
                    COUNT(DISTINCT s.skill_id) AS catalogue_skills
                FROM categories c
                LEFT JOIN agent_categories ac ON c.category_id = ac.category_id
                LEFT JOIN skills s ON c.category_id = s.category_id AND s.is_active = 1
                GROUP BY c.category_id, c.category_name
                ORDER BY c.category_name ASC
                """
            )
            cat_dist = [serialize_sql_row(r) for r in cur.fetchall()]

            return {
                "summary": {
                    **skill_stats,
                    "total_agents": total_agents,
                    "agents_with_skills": agents_with_skills,
                    "agents_with_categories": agents_with_categories,
                },
                "top_declared_skills": top_skills,
                "category_distribution": cat_dist,
            }
    finally:
        conn.close()
