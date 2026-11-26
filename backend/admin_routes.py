import logging
from flask import Blueprint, request, jsonify
from backend.auth_routes import authenticate_request
from backend.db import (
    normalize_role,
    find_user_by_id,
    get_mysql_connection,
    get_admin_overview_metrics,
    get_admin_agents,
    get_admin_tasks,
    get_admin_task_detail,
    get_task_metadata,
    create_task_with_requirements,
    update_task_with_requirements,
    set_task_status,
    delete_task,
    get_task_applicants,
    update_task_application_status,
    assign_task_application,
    unassign_task_application,
    complete_task_assignment,
    cancel_task_assignment,
    get_admin_task_assignments,
    get_admin_all_assignments,
    EligibilityViolationError,
    schedule_application_live_check,
    complete_application_live_check,
    get_admin_assessments,
    get_admin_reviews,
    get_admin_review_detail,
    update_admin_review_decision,
    get_admin_pending_verifications,
    review_agent_certification,
    review_agent_experience,
    get_agent_profile_data,
    get_admin_agent_dossier,
    admin_override_assessment_attempt,
    get_agent_assessment_history,
    get_assessment_topics_list,
    admin_create_assessment_topic,
    admin_update_assessment_topic,
    admin_get_topic_questions,
)

logger = logging.getLogger("verifymesh.admin")

admin_bp = Blueprint("admin", __name__, url_prefix="/api/admin")


def get_authenticated_admin():
    """
    Verify the Bearer token, server-side session, active account status, and enforce
    the Workforce Officer / Administrator role against the live MySQL database on every request.
    Returns (user_id, role, None) on success.
    Returns (None, None, (response, http_code)) on failure.
    """
    user, canonical_role, _session, err = authenticate_request(
        allowed_roles=("Administrator", "ADMIN", "Workforce Officer", "WORKFORCE_OFFICER", "Platform Administrator", "PLATFORM_ADMIN"),
        touch=True,
    )
    if err:
        return None, None, err
    return user["id"], canonical_role, None


# =====================================================================
# OVERVIEW METRICS
# =====================================================================

@admin_bp.route("/overview", methods=["GET"])
def admin_overview():
    """Return system-wide KPIs, active model info, and recent assessments."""
    user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    try:
        metrics = get_admin_overview_metrics()
        if metrics is None:
            return jsonify({"success": False, "error": "Failed to load overview metrics"}), 500

        # Runtime model metadata: Deterministic Eligibility is active; task suitability model configured
        from src.task_suitability_inference import task_suitability_engine
        model_info = task_suitability_engine.get_info()
        metrics["runtime_model"] = {
            "model_file": model_info.get("model_file", "verifymesh_stage2_suitability_pipeline_v3.joblib"),
            "model_name": model_info.get("model_name", "VerifyMesh_Stage2_Suitability_LR_v3"),
            "model_version": model_info.get("model_version", "3.0.0"),
            "model_path": model_info.get("model_path"),
            "model_sha256": model_info.get("model_sha256"),
            "model_loaded": model_info.get("model_loaded", True),
            "classes": model_info.get("classes", ["Not Suitable (0)", "Suitable (1)"]),
            "feature_count": model_info.get("features_count", 5),
            "features_count": model_info.get("features_count", 5),
            "expected_features": model_info.get("expected_features", []),
            "feature_descriptions": model_info.get("feature_descriptions", {}),
            "is_binary_gatekeeper": False,
            "eligibility_engine": "Deterministic Server-Side Rules",
            "decision_threshold": model_info.get("decision_threshold", 0.60),
            "moderate_threshold": model_info.get("moderate_threshold", 0.48),
            "advisory_tiers": model_info.get("advisory_tiers", {}),
            "is_advisory": True,
            "training_scenario": model_info.get("training_scenario"),
            "synthetic_data_disclaimer": model_info.get("synthetic_data_disclaimer")
        }

        return jsonify({
            "success": True,
            "data": metrics
        }), 200
    except Exception as e:
        logger.error(f"Error in admin overview: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


# =====================================================================
# AGENT DIRECTORY
# =====================================================================

@admin_bp.route("/agents", methods=["GET"])
def admin_agents():
    """Return directory of all agents with profile, attempts, and latest competency prediction."""
    user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    try:
        agents = get_admin_agents()
        return jsonify({
            "success": True,
            "data": agents,
            "count": len(agents)
        }), 200
    except Exception as e:
        logger.error(f"Error in admin agents: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/agents/<int:agent_id>/profile", methods=["GET"])
def admin_agent_profile(agent_id):
    """Fetch comprehensive dossier for an agent (contact, exp, certs, topic assessments, past tasks)."""
    _user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    try:
        profile = get_admin_agent_dossier(agent_id)
        if not profile:
            return jsonify({"success": False, "error": "Agent not found"}), 404

        return jsonify({"success": True, "data": profile}), 200
    except Exception as e:
        logger.error(f"Error fetching agent profile for agent {agent_id}: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


# =====================================================================
# TASK MANAGEMENT
# =====================================================================

@admin_bp.route("/tasks", methods=["GET"])
def admin_tasks():
    """Return all tasks with their configured eligibility requirements."""
    user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    try:
        tasks = get_admin_tasks()
        return jsonify({
            "success": True,
            "data": tasks,
            "count": len(tasks)
        }), 200
    except Exception as e:
        logger.error(f"Error in admin tasks: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/tasks/metadata", methods=["GET"])
def admin_tasks_metadata():
    """Return category, certification, and skill lookup lists for task configuration."""
    user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    try:
        metadata = get_task_metadata()
        return jsonify({
            "success": True,
            "data": metadata
        }), 200
    except Exception as e:
        logger.error(f"Error in admin tasks metadata: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/tasks/<int:task_id>", methods=["GET"])
def admin_get_task(task_id):
    """Retrieve full details for a single task."""
    user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    try:
        task = get_admin_task_detail(task_id)
        if not task:
            return jsonify({"success": False, "error": f"Task {task_id} not found."}), 404
        return jsonify({
            "success": True,
            "data": task
        }), 200
    except Exception as e:
        logger.error(f"Error fetching task {task_id}: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/tasks", methods=["POST"])
def admin_create_task():
    """Create a new task and its eligibility requirements."""
    user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    data = request.get_json(silent=True) or {}
    try:
        res = create_task_with_requirements(data, admin_user_id=user_id)
        return jsonify({
            "success": True,
            "message": "Task created successfully.",
            "data": res
        }), 201
    except ValueError as ve:
        return jsonify({"success": False, "error": str(ve)}), 400
    except Exception as e:
        logger.error(f"Error creating task: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/tasks/<int:task_id>", methods=["PUT"])
def admin_update_task(task_id):
    """Update an existing task and its eligibility requirements."""
    user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    data = request.get_json(silent=True) or {}
    try:
        update_task_with_requirements(task_id, data, admin_user_id=user_id)
        return jsonify({
            "success": True,
            "message": f"Task {task_id} updated successfully."
        }), 200
    except ValueError as ve:
        return jsonify({"success": False, "error": str(ve)}), 400
    except Exception as e:
        logger.error(f"Error updating task {task_id}: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/tasks/<int:task_id>/status", methods=["PATCH"])
def admin_set_task_status(task_id):
    """Update task lifecycle status (e.g. ACTIVE, INACTIVE, DRAFT, COMPLETED)."""
    user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    data = request.get_json(silent=True) or {}
    status = data.get("status")
    if not status:
        return jsonify({"success": False, "error": "Status is required."}), 400

    try:
        set_task_status(task_id, status, admin_user_id=user_id)
        return jsonify({
            "success": True,
            "message": f"Task {task_id} status updated to {status}."
        }), 200
    except ValueError as ve:
        return jsonify({"success": False, "error": str(ve)}), 400
    except Exception as e:
        logger.error(f"Error updating status for task {task_id}: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/tasks/<int:task_id>", methods=["DELETE"])
def admin_delete_task(task_id):
    """Permanently delete a task and its associated configurations."""
    user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    try:
        delete_task(task_id, admin_user_id=user_id)
        return jsonify({
            "success": True,
            "message": f"Task {task_id} deleted successfully."
        }), 200
    except ValueError as ve:
        code = 404 if "not found" in str(ve).lower() else 400
        return jsonify({"success": False, "error": str(ve)}), code
    except Exception as e:
        logger.error(f"Error deleting task {task_id}: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/tasks/<int:task_id>/applications", methods=["GET"])
def admin_get_task_applications(task_id):
    """Retrieve all applicants for a given task with requirement fulfillment details."""
    user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    try:
        applicants = get_task_applicants(task_id)
        return jsonify({
            "success": True,
            "data": applicants,
            "count": len(applicants)
        }), 200
    except Exception as e:
        logger.error(f"Error fetching applicants for task {task_id}: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/applications/<int:application_id>/assign", methods=["POST"])
def admin_assign_task_application(application_id):
    """
    Formally assign a task application to an eligible applicant.
    Authoritatively validates all deterministic Stage 1 requirements before creating
    the formal `task_assignments` record.
    """
    user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    try:
        body = request.get_json(silent=True) or {}
        override_reason = body.get("override_reason")
        assignment_data = {
            key: body.get(key)
            for key in (
                "start_date",
                "end_date",
                "assignment_instructions",
                "contact_name",
                "contact_email",
                "contact_phone",
                "assignment_terms",
            )
            if key in body
        }
        res = assign_task_application(
            application_id,
            admin_user_id=user_id,
            override_reason=override_reason,
            assignment_data=assignment_data,
        )
        return jsonify({
            "success": True,
            "message": "Task successfully assigned to applicant.",
            "data": res
        }), 200
    except EligibilityViolationError as ev:
        return jsonify({
            "success": False,
            "error": str(ev),
            "unmet_requirements": ev.unmet_requirements,
            "eligibility": ev.eligibility,
        }), 400
    except ValueError as ve:
        return jsonify({"success": False, "error": str(ve)}), 400
    except Exception as e:
        logger.error(f"Error assigning task application {application_id}: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/applications/<int:application_id>/unassign", methods=["POST"])
def admin_unassign_task_application(application_id):
    """Cancel an assignment for a task application and reopen task to ACTIVE if positions remain."""
    user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    try:
        body = request.get_json(silent=True) or {}
        reason = body.get("reason")
        res = unassign_task_application(application_id, admin_user_id=user_id, reason=reason)
        return jsonify({
            "success": True,
            "message": "Assignment cancelled. Application returned to Shortlisted.",
            "data": res,
        }), 200
    except ValueError as ve:
        return jsonify({"success": False, "error": str(ve)}), 400
    except Exception as e:
        logger.error(f"Error cancelling assignment for application {application_id}: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/assignments", methods=["GET"])
def admin_get_all_assignments():
    """List formal task assignments across all tasks for the Workforce Officer Assignments tab."""
    _user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    status_filter = request.args.get("status")
    try:
        rows = get_admin_all_assignments(status_filter=status_filter)
        active_count = sum(1 for r in rows if r.get("assignment_status") == "ASSIGNED")
        completed_count = sum(1 for r in rows if r.get("assignment_status") == "COMPLETED")
        cancelled_count = sum(1 for r in rows if r.get("assignment_status") == "CANCELLED")
        return jsonify({
            "success": True,
            "data": rows,
            "count": len(rows),
            "active_count": active_count,
            "completed_count": completed_count,
            "cancelled_count": cancelled_count,
        }), 200
    except Exception as e:
        logger.error(f"Error fetching all assignments: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/tasks/<int:task_id>/assignments", methods=["GET"])
def admin_get_task_assignments(task_id):
    """List formal assignment records (ASSIGNED, COMPLETED, CANCELLED) for a task."""
    _user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    try:
        rows = get_admin_task_assignments(task_id)
        return jsonify({"success": True, "data": rows, "count": len(rows)}), 200
    except Exception as e:
        logger.error(f"Error fetching assignments for task {task_id}: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/assignments/<int:assignment_id>/complete", methods=["POST"])
def admin_complete_task_assignment(assignment_id):
    """Mark an active assignment as COMPLETED."""
    user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    try:
        body = request.get_json(silent=True) or {}
        notes = body.get("completion_notes") or body.get("notes")
        performance_rating = (
            body.get("performance_rating")
            if "performance_rating" in body
            else body.get("rating")
        )
        res = complete_task_assignment(
            assignment_id,
            admin_user_id=user_id,
            completion_notes=notes,
            performance_rating=performance_rating,
        )
        return jsonify({
            "success": True,
            "message": "Assignment marked as completed.",
            "data": res,
        }), 200
    except ValueError as ve:
        return jsonify({"success": False, "error": str(ve)}), 400
    except Exception as e:
        logger.error(f"Error completing assignment {assignment_id}: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/assignments/<int:assignment_id>/cancel", methods=["POST"])
def admin_cancel_task_assignment(assignment_id):
    """Cancel an active assignment by assignment ID and reopen task slot if applicable."""
    user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    try:
        body = request.get_json(silent=True) or {}
        reason = body.get("reason")
        res = cancel_task_assignment(assignment_id, admin_user_id=user_id, reason=reason)
        return jsonify({
            "success": True,
            "message": "Assignment cancelled. Application returned to Shortlisted.",
            "data": res,
        }), 200
    except ValueError as ve:
        return jsonify({"success": False, "error": str(ve)}), 400
    except Exception as e:
        logger.error(f"Error cancelling assignment {assignment_id}: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/applications/<int:application_id>/status", methods=["POST"])
def admin_update_application_status(application_id):
    """Update status of an application (e.g., Shortlisted, Under Review, Rejected)."""
    user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    data = request.get_json(silent=True) or {}
    status = data.get("status")
    notes = data.get("notes")
    if not status:
        return jsonify({"success": False, "error": "Status is required."}), 400

    try:
        res = update_task_application_status(application_id, status, notes=notes, admin_user_id=user_id)
        return jsonify({
            "success": True,
            "message": f"Application status updated to {status}.",
            "data": res
        }), 200
    except ValueError as ve:
        return jsonify({"success": False, "error": str(ve)}), 400
    except Exception as e:
        logger.error(f"Error updating application {application_id} status: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/applications/<int:application_id>/schedule-live-check", methods=["POST"])
def admin_schedule_live_check(application_id):
    """Schedule an optional Post-Shortlist Live Verification check for an applicant."""
    user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    data = request.get_json(silent=True) or {}
    scheduled_at = data.get("scheduled_at")
    meeting_url = data.get("meeting_url")
    notes = data.get("notes")

    try:
        res = schedule_application_live_check(
            application_id,
            scheduled_at=scheduled_at,
            meeting_url=meeting_url,
            notes=notes,
            admin_user_id=user_id,
        )
        return jsonify({
            "success": True,
            "message": "Live verification check scheduled.",
            "data": res,
        }), 200
    except ValueError as ve:
        return jsonify({"success": False, "error": str(ve)}), 400
    except Exception as e:
        logger.error(f"Error scheduling live check for application {application_id}: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/applications/<int:application_id>/complete-live-check", methods=["POST"])
def admin_complete_live_check(application_id):
    """Record the outcome ('PASSED' or 'FAILED') of a Post-Shortlist Live Verification check."""
    user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    data = request.get_json(silent=True) or {}
    outcome = (data.get("outcome") or "").upper()
    notes = data.get("notes")

    try:
        res = complete_application_live_check(
            application_id,
            outcome=outcome,
            notes=notes,
            admin_user_id=user_id,
        )
        return jsonify({
            "success": True,
            "message": f"Live verification marked as {outcome}.",
            "data": res,
        }), 200
    except ValueError as ve:
        return jsonify({"success": False, "error": str(ve)}), 400
    except Exception as e:
        logger.error(f"Error completing live check for application {application_id}: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


# =====================================================================
# ASSESSMENT AUDIT HISTORY
# =====================================================================

@admin_bp.route("/assessments", methods=["GET"])
def admin_assessments():
    """Return historical assessment attempts across all agents with ML predictions."""
    user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    try:
        assessments = get_admin_assessments()
        return jsonify({
            "success": True,
            "data": assessments,
            "count": len(assessments)
        }), 200
    except Exception as e:
        logger.error(f"Error in admin assessments: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/assessments/topics", methods=["GET"])
def admin_get_topics():
    """Retrieve all assessment topics with full metadata, version, and attempt limits."""
    _user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    try:
        topics = get_assessment_topics_list()
        return jsonify({
            "success": True,
            "data": topics,
            "count": len(topics)
        }), 200
    except Exception as e:
        logger.error(f"Error fetching admin topics: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/assessments/topics", methods=["POST"])
def admin_create_topic():
    """Workforce Officer: Create a new assessment topic with audit logging."""
    admin_user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    payload = request.get_json(silent=True) or {}
    if not payload.get("topic_name"):
        return jsonify({"success": False, "error": "topic_name is required."}), 400

    try:
        topic_id = admin_create_assessment_topic(admin_user_id, payload)
        return jsonify({
            "success": True,
            "message": "Assessment topic created successfully.",
            "data": {"topic_id": topic_id, "version": 1}
        }), 201
    except Exception as e:
        logger.error(f"Error creating topic: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/assessments/topics/<int:topic_id>", methods=["PUT"])
def admin_update_topic(topic_id):
    """Workforce Officer: Update assessment topic configuration and increment version."""
    admin_user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    payload = request.get_json(silent=True) or {}
    try:
        success, msg = admin_update_assessment_topic(admin_user_id, topic_id, payload)
        if not success:
            return jsonify({"success": False, "error": msg}), 400
        return jsonify({
            "success": True,
            "message": "Assessment topic updated and version incremented."
        }), 200
    except Exception as e:
        logger.error(f"Error updating topic {topic_id}: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/assessments/topics/<int:topic_id>/questions", methods=["GET"])
def admin_view_topic_questions(topic_id):
    """Admin-only: View questions for a topic including correct_answer and points."""
    _admin_user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    try:
        questions = admin_get_topic_questions(topic_id)
        return jsonify({
            "success": True,
            "data": questions,
            "count": len(questions)
        }), 200
    except Exception as e:
        logger.error(f"Error viewing topic questions: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


# =====================================================================
# ELIGIBILITY REVIEWS
# =====================================================================

@admin_bp.route("/reviews", methods=["GET"])
def admin_reviews():
    """Return eligibility evaluations from v_eligibility_summary."""
    user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    try:
        reviews = get_admin_reviews()
        return jsonify({
            "success": True,
            "data": reviews,
            "count": len(reviews)
        }), 200
    except Exception as e:
        logger.error(f"Error in admin reviews: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/reviews/<int:evaluation_id>", methods=["GET"])
def admin_review_detail(evaluation_id):
    """Return full detail of an eligibility evaluation including check criteria."""
    user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    try:
        detail = get_admin_review_detail(evaluation_id)
        if not detail:
            return jsonify({"success": False, "error": "Eligibility review record not found."}), 404

        return jsonify({
            "success": True,
            "data": detail
        }), 200
    except Exception as e:
        logger.error(f"Error in admin review detail: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/reviews/<int:evaluation_id>/review", methods=["POST"])
def admin_submit_review(evaluation_id):
    """Record officer review decision on an eligibility evaluation."""
    user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    payload = request.get_json(silent=True) or {}
    decision = payload.get("decision", "").upper()
    comments = payload.get("comments", "").strip()

    if decision not in ["APPROVED", "REJECTED"]:
        return jsonify({"success": False, "error": "Decision must be APPROVED or REJECTED."}), 400

    success, msg = update_admin_review_decision(evaluation_id, decision, user_id, comments)
    if not success:
        return jsonify({"success": False, "error": msg}), 500

    return jsonify({"success": True, "message": msg}), 200


# =====================================================================
# AGENT CREDENTIAL & WORK VERIFICATION
# =====================================================================

@admin_bp.route("/verifications", methods=["GET"])
def admin_verifications():
    """Return all pending and historical certification and experience verification requests."""
    user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    try:
        verifs = get_admin_pending_verifications()
        return jsonify({
            "success": True,
            "data": verifs
        }), 200
    except Exception as e:
        logger.error(f"Error in admin verifications: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/verifications/certifications/<int:cert_id>/document", methods=["GET"])
def admin_view_certification_document(cert_id):
    """Serve an uploaded certificate document to an authorized Workforce Officer for verification."""
    admin_user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    from flask import send_file
    from backend.skills_and_docs import get_certificate_document_record
    from backend.file_security import resolve_certificate_file_path, sanitize_display_filename
    from backend.db import log_audit_event

    rec = get_certificate_document_record(cert_id)
    if not rec:
        return jsonify({"success": False, "error": "Certification record not found"}), 404
    if not rec.get("document_storage_key"):
        return jsonify({"success": False, "error": "No supporting document uploaded for this certification."}), 404

    file_path = resolve_certificate_file_path(rec["document_storage_key"])
    if not file_path:
        return jsonify({"success": False, "error": "Document file unavailable on server."}), 404

    log_audit_event(
        admin_user_id,
        "CERTIFICATION_DOCUMENT_VIEWED",
        "agent_certifications",
        cert_id,
        "Workforce Officer inspected supporting certificate document",
    )

    resp = send_file(
        str(file_path),
        mimetype=rec.get("document_mime_type") or "application/octet-stream",
        as_attachment=False,
        download_name=sanitize_display_filename(rec.get("document_original_name")),
    )
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["Cache-Control"] = "no-store"
    return resp


@admin_bp.route("/skills-catalogue", methods=["GET"])
def admin_skills_catalogue():
    """Return active skills catalogue for Workforce Officer task creation and applicant review."""
    user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    from backend.skills_and_docs import get_skills_catalogue
    category_id = request.args.get("category_id")
    search = request.args.get("search")
    skills = get_skills_catalogue(include_inactive=False, category_id=category_id, search=search)
    return jsonify({"success": True, "data": skills}), 200


@admin_bp.route("/verifications/certifications/<int:cert_id>/review", methods=["POST"])
def admin_review_certification(cert_id):
    """Approve or reject a submitted agent certification."""
    admin_user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    payload = request.get_json(silent=True) or {}
    decision = payload.get("decision")
    rejection_reason = payload.get("rejection_reason")

    if not decision:
        return jsonify({"success": False, "error": "Decision ('VERIFIED' or 'REJECTED') is required."}), 400

    try:
        res = review_agent_certification(admin_user_id, cert_id, decision, rejection_reason=rejection_reason)
        return jsonify({
            "success": True,
            "message": f"Certification successfully marked as {decision}.",
            "data": res
        }), 200
    except ValueError as ve:
        return jsonify({"success": False, "error": str(ve)}), 400
    except Exception as e:
        logger.error(f"Error reviewing certification {cert_id}: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/verifications/experiences/<int:exp_id>/review", methods=["POST"])
def admin_review_experience(exp_id):
    """Approve or reject a submitted agent work experience."""
    admin_user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    payload = request.get_json(silent=True) or {}
    decision = payload.get("decision")
    rejection_reason = payload.get("rejection_reason")

    if not decision:
        return jsonify({"success": False, "error": "Decision ('VERIFIED' or 'REJECTED') is required."}), 400

    try:
        res = review_agent_experience(admin_user_id, exp_id, decision, rejection_reason=rejection_reason)
        return jsonify({
            "success": True,
            "message": f"Work experience successfully marked as {decision}. Recalculated verified months: {res.get('recalculated_months')}.",
            "data": res
        }), 200
    except ValueError as ve:
        return jsonify({"success": False, "error": str(ve)}), 400
    except Exception as e:
        logger.error(f"Error reviewing experience {exp_id}: {e}")
        return jsonify({"success": False, "error": str(e)}), 500


@admin_bp.route("/agents/<int:agent_id>/assessment-override", methods=["POST"])
def admin_override_agent_assessment(agent_id):
    """
    Workforce Officer administrative exception process.
    Actions:
      - 'GRANT_EXTRA_ATTEMPT': Grants +1 attempt quota.
      - 'REOPEN_ATTEMPT': Reopens an expired attempt for 30 minutes.
      - 'CANCEL_ATTEMPT': Marks an attempt CANCELLED so it is exempt from quota.
    """
    admin_user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    payload = request.get_json(silent=True) or {}
    topic_id = payload.get("topic_id")
    action = payload.get("action")
    reason = payload.get("reason")
    attempt_id = payload.get("attempt_id")

    if not action or not reason:
        return jsonify({"success": False, "error": "Action and mandatory reason are required."}), 400

    try:
        success, msg = admin_override_assessment_attempt(
            admin_user_id=admin_user_id,
            agent_id=agent_id,
            topic_id=topic_id,
            action=action,
            reason=reason,
            attempt_id=attempt_id
        )
        if not success:
            return jsonify({"success": False, "error": msg}), 400

        return jsonify({
            "success": True,
            "message": msg,
            "data": {
                "agent_id": agent_id,
                "topic_id": topic_id,
                "action": action,
                "reason": reason
            }
        }), 200
    except Exception as e:
        logger.error(f"Error granting assessment override: {e}")
        return jsonify({"success": False, "error": f"Failed to apply override: {str(e)}"}), 500


@admin_bp.route("/agents/<int:agent_id>/assessment-history", methods=["GET"])
def admin_get_agent_assessment_history(agent_id):
    """Fetch complete assessment attempt history for an agent."""
    _admin_user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    topic_id = request.args.get("topic_id")
    try:
        history = get_agent_assessment_history(agent_id, topic_id=int(topic_id) if topic_id else None)
        return jsonify({
            "success": True,
            "data": history
        }), 200
    except Exception as e:
        logger.error(f"Error fetching assessment history: {e}")
        return jsonify({"success": False, "error": f"Failed to fetch assessment history: {str(e)}"}), 500


@admin_bp.route("/retake-requests", methods=["GET"])
def admin_list_retake_requests():
    """List agent assessment retake requests for Workforce Officer review."""
    _admin_user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    from backend.retake_requests import get_admin_retake_requests
    status_filter = request.args.get("status")
    rows = get_admin_retake_requests(status_filter=status_filter)
    return jsonify({"success": True, "data": rows}), 200


@admin_bp.route("/retake-requests/<int:request_id>/review", methods=["POST"])
def admin_review_retake_request(request_id):
    """Approve (+1 attempt) or deny an agent's assessment retake request."""
    admin_user_id, _role, err = get_authenticated_admin()
    if err:
        return err

    payload = request.get_json(silent=True) or {}
    decision = payload.get("decision")
    review_notes = payload.get("review_notes")

    from backend.retake_requests import review_retake_request
    try:
        res = review_retake_request(admin_user_id, request_id, decision, review_notes=review_notes)
        return jsonify({
            "success": True,
            "message": f"Retake request {res['status'].lower()} successfully.",
            "data": res,
        }), 200
    except ValueError as ve:
        return jsonify({"success": False, "error": str(ve)}), 400
    except Exception as e:
        logger.error(f"Error reviewing retake request {request_id}: {e}")
        return jsonify({"success": False, "error": str(e)}), 500



