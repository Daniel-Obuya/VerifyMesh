import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  AlertCircle,
  AlertTriangle,
  Award,
  Briefcase,
  Building,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Clock,
  DollarSign,
  Globe,
  ListChecks,
  Lock,
  MapPin,
  ShieldCheck,
  Sparkles,
  Target,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { competencyService } from '../services/competencyService';
import { NotificationBell } from '../components/dashboard/NotificationBell';
import {
  ApplicationStateBadge,
  StatusPill,
} from '../components/tasks/TaskStatusBadges';
import { formatDateDisplay } from '../utils/taskStatusUtils';

export const TaskDetailsPage = () => {
  const { taskId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [task, setTask] = useState(null);
  const [retakeRequests, setRetakeRequests] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  // Application submission state
  const [applicationNotes, setApplicationNotes] = useState('');
  const [isApplying, setIsApplying] = useState(false);
  const [applyError, setApplyError] = useState(null);
  const [applySuccess, setApplySuccess] = useState(null);

  // Native <dialog> retake appeal modal state
  const retakeDialogRef = useRef(null);
  const [retakeTopic, setRetakeTopic] = useState(null);
  const [retakeReason, setRetakeReason] = useState('');
  const [retakeError, setRetakeError] = useState(null);
  const [isSubmittingRetake, setIsSubmittingRetake] = useState(false);

  const loadTaskPage = async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [taskRes, retakesRes] = await Promise.all([
        competencyService.getTaskDetails(taskId),
        competencyService.getRetakeRequests().catch(() => null),
      ]);

      if (taskRes?.success && taskRes.data) {
        setTask(taskRes.data);
      } else {
        throw new Error(taskRes?.error || 'Task opportunity could not be found.');
      }

      if (retakesRes?.success && Array.isArray(retakesRes.data)) {
        setRetakeRequests(retakesRes.data);
      }
    } catch (err) {
      setLoadError(err?.data?.error || err?.message || 'Unable to load task details.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (taskId) {
      loadTaskPage();
    } else {
      setIsLoading(false);
      setLoadError('Invalid task identifier.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId]);

  useEffect(() => {
    const dialog = retakeDialogRef.current;
    if (!dialog) return;
    if (retakeTopic && !dialog.open) {
      dialog.showModal();
    } else if (!retakeTopic && dialog.open) {
      dialog.close();
    }
  }, [retakeTopic]);

  const rawName = user?.full_name || user?.fullName || user?.username || 'Agent';
  const cleanName = rawName.replace(/\s*\(Verified\)/gi, '').trim();
  const initials = cleanName
    ? cleanName
        .split(' ')
        .filter(Boolean)
        .map((n) => n[0])
        .join('')
        .substring(0, 2)
        .toUpperCase()
    : 'AG';

  const handleApply = async (e) => {
    if (e) e.preventDefault();
    if (!task) return;
    setIsApplying(true);
    setApplyError(null);
    setApplySuccess(null);
    try {
      const res = await competencyService.applyForTask(task.task_id, applicationNotes.trim());
      if (res?.success) {
        setApplySuccess('Your application has been submitted and recorded.');
        await loadTaskPage();
      } else {
        setApplyError(res?.error || 'Failed to submit application.');
      }
    } catch (err) {
      setApplyError(err?.data?.error || err?.message || 'Unable to submit application.');
    } finally {
      setIsApplying(false);
    }
  };

  const handleSubmitRetake = async (e) => {
    e.preventDefault();
    if (!retakeTopic) return;
    if (retakeReason.trim().length < 10) {
      setRetakeError('Please enter at least 10 characters explaining your retake request.');
      return;
    }
    setIsSubmittingRetake(true);
    setRetakeError(null);
    try {
      const res = await competencyService.requestTopicRetake(
        retakeTopic.topic_id,
        retakeReason.trim()
      );
      if (res?.success) {
        setRetakeTopic(null);
        setRetakeReason('');
        await loadTaskPage();
      } else {
        setRetakeError(res?.error || 'Could not submit retake request.');
      }
    } catch (err) {
      setRetakeError(err?.data?.error || err?.message || 'Failed to submit retake request.');
    } finally {
      setIsSubmittingRetake(false);
    }
  };

  // Compute skills arrays safely from Stage 1-3 payload
  const { mandatorySkills, preferredSkills } = useMemo(() => {
    if (!task) return { mandatorySkills: [], preferredSkills: [] };
    const spec = task.skills_specification;
    if (
      spec &&
      ((Array.isArray(spec.mandatory) && spec.mandatory.length > 0) ||
        (Array.isArray(spec.preferred) && spec.preferred.length > 0))
    ) {
      return {
        mandatorySkills: spec.mandatory || [],
        preferredSkills: spec.preferred || [],
      };
    }
    if (Array.isArray(task.task_skills) && task.task_skills.length > 0) {
      const mand = [];
      const pref = [];
      task.task_skills.forEach((sk) => {
        if (!sk?.skill_name) return;
        if (sk.is_mandatory === false || sk.is_mandatory === 0) {
          pref.push(sk.skill_name);
        } else {
          mand.push(sk.skill_name);
        }
      });
      return { mandatorySkills: mand, preferredSkills: pref };
    }
    if (task.required_skills) {
      return {
        mandatorySkills: String(task.required_skills)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        preferredSkills: [],
      };
    }
    return { mandatorySkills: [], preferredSkills: [] };
  }, [task]);

  const legacyDeliverablesLines = useMemo(() => {
    if (!task?.deliverables) return [];
    return String(task.deliverables)
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*[-*•]\s*/, '').trim())
      .filter(Boolean);
  }, [task]);

  const readinessSummary = useMemo(() => {
    if (!task) return { met: 0, total: 0, pct: 0, pillars: [] };
    const prereqs = task.prerequisites || {};
    const pillars = [];

    // 1. Experience pillar (always shown if minimum_experience_months > 0, or informative if 0)
    const expRequired = Number(task.minimum_experience_months || 0) > 0;
    const expStatus = prereqs.experience_status || (expRequired ? (prereqs.experience_met ? 'Verified' : 'Outstanding') : 'Not Required');
    if (expRequired) {
      pillars.push({
        key: 'experience',
        label: 'Verified Work Experience',
        met: Boolean(prereqs.experience_met),
        status: expStatus,
        detail: `${prereqs.agent_experience_months ?? 0} / ${task.minimum_experience_months} months`,
      });
    }

    // 2. Certifications pillar
    const hasCertReqs =
      (Array.isArray(prereqs.certification_checks) && prereqs.certification_checks.length > 0) ||
      (Array.isArray(task.required_certifications) && task.required_certifications.length > 0);
    if (hasCertReqs) {
      pillars.push({
        key: 'certifications',
        label: 'Required Certifications',
        met: Boolean(prereqs.certification_met),
        status: prereqs.certification_status || (prereqs.certification_met ? 'Verified' : 'Outstanding'),
        detail: `${prereqs.certification_checks?.filter((c) => c.status === 'Verified').length ?? 0} of ${prereqs.certification_checks?.length ?? task.required_certifications?.length ?? 1} verified`,
      });
    }

    // 3. Competency Assessment pillar
    if (task.exam_required) {
      const assessStatus =
        prereqs.assessment_status ||
        (prereqs.assessment_met ? 'Passed' : task.exam_status || 'Not Started');
      pillars.push({
        key: 'assessment',
        label: 'Competency Assessments',
        met: Boolean(prereqs.assessment_met),
        status: assessStatus,
        detail: task.topics_total
          ? `${task.topics_passed_count ?? 0} of ${task.topics_total} topics passed`
          : assessStatus,
      });
    }

    const total = pillars.length;
    const met = pillars.filter((p) => p.met).length;
    const pct = total === 0 ? 100 : Math.round((met / total) * 100);
    return { met, total, pct, pillars };
  }, [task]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#070b14] text-[#e8ebf7] flex items-center justify-center font-sans relative">
        <div className="fixed inset-0 pointer-events-none z-0">
          <div className="absolute top-0 left-1/4 w-[600px] h-[400px] bg-indigo-600/6 blur-[140px] rounded-full" />
          <div className="absolute top-1/3 right-10 w-[500px] h-[350px] bg-blue-500/5 blur-[130px] rounded-full" />
        </div>
        <div className="text-center space-y-3 relative z-10">
          <div className="w-10 h-10 border-3 border-indigo-500 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-semibold text-slate-400">
            Loading opportunity specification and readiness checks...
          </p>
        </div>
      </div>
    );
  }

  if (loadError || !task) {
    return (
      <div className="min-h-screen bg-[#070b14] text-[#e8ebf7] flex items-center justify-center font-sans p-4 relative">
        <div className="fixed inset-0 pointer-events-none z-0">
          <div className="absolute top-0 left-1/4 w-[600px] h-[400px] bg-indigo-600/6 blur-[140px] rounded-full" />
          <div className="absolute top-1/3 right-10 w-[500px] h-[350px] bg-blue-500/5 blur-[130px] rounded-full" />
        </div>
        <div className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-8 max-w-md w-full text-center space-y-4 shadow-xl relative z-10">
          <div className="w-12 h-12 rounded-full bg-rose-950/60 border border-rose-500/40 text-rose-400 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-bold font-sora text-white">Opportunity Unavailable</h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            {loadError || 'This task opportunity could not be found or is no longer open.'}
          </p>
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="w-full py-2.5 bg-gradient-to-r from-[#2942d9] to-[#5a6ef0] hover:brightness-110 text-white text-xs font-semibold rounded-xl shadow-lg shadow-indigo-600/20 transition-all cursor-pointer"
          >
            Back to Opportunities
          </button>
        </div>
      </div>
    );
  }

  const prereqs = task.prerequisites || {};
  const appStatus = task.application_status || 'Not Applied';
  const hasApplied = appStatus !== 'Not Applied' && appStatus !== 'Withdrawn';
  const isAssigned = Boolean(
    task.has_confirmed_assignment || (appStatus === 'Assigned' && task.assignment_id)
  );
  const canApply = Boolean(task.can_apply && !hasApplied);

  const deadlineFormatted = formatDateDisplay(task.application_deadline);
  const startFormatted = formatDateDisplay(task.start_date);
  const isDeadlinePassed = task.state === 'Deadline Passed';
  const remainingPositions =
    typeof task.remaining_positions === 'number'
      ? task.remaining_positions
      : Math.max(0, (task.positions_count || 1) - (task.assigned_count || 0));

  const certChecks = Array.isArray(prereqs.certification_checks)
    ? prereqs.certification_checks
    : Array.isArray(task.required_certifications)
      ? task.required_certifications.map((c) => ({
          certification_id: c.certification_id,
          certification_name: c.certification_name,
          status: prereqs.certification_met ? 'Verified' : prereqs.certification_status || 'Missing',
        }))
      : [];

  const requiredTopics = Array.isArray(task.required_topics) ? task.required_topics : [];
  const nextUnpassedTopic =
    requiredTopics.find((rt) => rt.status !== 'Passed') || requiredTopics[0] || null;

  const ArrangementIcon =
    task.work_arrangement === 'Hybrid'
      ? Building
      : task.work_arrangement === 'On-site'
        ? MapPin
        : Globe;

  // Determine highest-priority actionable next step when not yet eligible to apply
  const renderPrimaryActionControl = () => {
    if (isAssigned) {
      return (
        <div className="space-y-3">
          <div className="p-3.5 rounded-xl bg-emerald-950/40 border border-emerald-500/40 text-xs text-emerald-200 space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-emerald-300">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Assignment Confirmed</span>
            </div>
            {task.assigned_at && (
              <p className="text-[11px] text-slate-300">
                Assigned on {formatDateDisplay(task.assigned_at)}
              </p>
            )}
            <p className="text-[11px] text-slate-300 leading-relaxed">
              You have been selected for this task. All mandatory requirements were verified prior to assignment.
            </p>
          </div>
          {task.assignment_id && (
            <button
              type="button"
              onClick={() => navigate(`/assignments/${task.assignment_id}`)}
              className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#2942d9] to-[#5a6ef0] hover:brightness-110 text-white font-bold text-xs shadow-[0_0_20px_rgba(70,93,235,0.3)] flex items-center justify-center gap-2 cursor-pointer transition-all"
            >
              <span>View Assignment Details</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      );
    }

    if (hasApplied) {
      return (
        <div className="p-3.5 rounded-xl bg-blue-950/40 border border-blue-500/40 text-xs text-blue-200 space-y-1">
          <div className="flex items-center gap-2 font-semibold text-white">
            <Clock className="w-4 h-4 text-blue-400 shrink-0" />
            <span>Application Status: {appStatus}</span>
          </div>
          {task.applied_at && (
            <p className="text-[11px] text-slate-300">
              Submitted on {formatDateDisplay(task.applied_at)}
            </p>
          )}
        </div>
      );
    }

    if (canApply) {
      return (
        <form onSubmit={handleApply} className="space-y-3">
          {applyError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/40 text-xs text-rose-300 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{applyError}</span>
            </div>
          )}

          {applySuccess && (
            <div
              role="status"
              className="p-3 rounded-xl bg-emerald-950/50 border border-emerald-500/40 text-xs text-emerald-300 flex items-start gap-2"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>{applySuccess}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="agent-application-notes"
              className="block text-[11px] font-semibold text-slate-300 mb-1"
            >
              Application Note <span className="text-slate-500 font-normal">(Optional)</span>
            </label>
            <textarea
              id="agent-application-notes"
              rows={2}
              maxLength={500}
              placeholder="Briefly note your availability or relevant context for the Workforce Officer..."
              value={applicationNotes}
              onChange={(e) => setApplicationNotes(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#080d1a] border border-[#1e2a4a] text-white placeholder:text-slate-500 text-xs focus:outline-none focus:border-emerald-500 transition-all"
            />
          </div>

          <button
            type="submit"
            disabled={isApplying}
            className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 hover:brightness-110 text-white font-bold text-xs shadow-[0_0_20px_rgba(16,185,129,0.3)] flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-50"
          >
            {isApplying ? (
              <>
                <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                <span>Submitting Application...</span>
              </>
            ) : (
              <>
                <span>Submit Application</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>
      );
    }

    // Prioritized deterministic next step when blocked
    if (remainingPositions <= 0 || isDeadlinePassed || task.status !== 'ACTIVE') {
      return (
        <button
          type="button"
          disabled
          className="w-full py-2.5 px-4 rounded-xl bg-[#12192e] text-slate-400 font-semibold text-xs border border-[#232f52] cursor-not-allowed flex items-center justify-center gap-2"
        >
          <Lock className="w-3.5 h-3.5" />
          <span>{task.state || 'Applications Closed'}</span>
        </button>
      );
    }

    if (certChecks.length > 0 && !prereqs.certification_met) {
      if (prereqs.certification_pending) {
        return (
          <button
            type="button"
            onClick={() => navigate('/profile?tab=certifications')}
            className="w-full py-2.5 px-4 rounded-xl bg-amber-950/50 hover:bg-amber-900/50 text-amber-200 font-semibold text-xs border border-amber-500/40 flex items-center justify-center gap-2 cursor-pointer transition-all"
          >
            <Clock className="w-3.5 h-3.5 text-amber-400" />
            <span>Check Certification Review Status</span>
          </button>
        );
      }
      return (
        <button
          type="button"
          onClick={() => navigate('/profile?tab=certifications')}
          className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#2942d9] to-[#5a6ef0] hover:brightness-110 text-white font-semibold text-xs shadow-lg shadow-indigo-500/25 flex items-center justify-center gap-2 cursor-pointer transition-all"
        >
          <span>Upload Required Certification</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      );
    }

    if (Number(task.minimum_experience_months || 0) > 0 && !prereqs.experience_met) {
      if (prereqs.experience_pending) {
        return (
          <button
            type="button"
            onClick={() => navigate('/profile?tab=experience')}
            className="w-full py-2.5 px-4 rounded-xl bg-amber-950/50 hover:bg-amber-900/50 text-amber-200 font-semibold text-xs border border-amber-500/40 flex items-center justify-center gap-2 cursor-pointer transition-all"
          >
            <Clock className="w-3.5 h-3.5 text-amber-400" />
            <span>Check Experience Verification</span>
          </button>
        );
      }
      return (
        <button
          type="button"
          onClick={() => navigate('/profile?tab=experience')}
          className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#2942d9] to-[#5a6ef0] hover:brightness-110 text-white font-semibold text-xs shadow-lg shadow-indigo-500/25 flex items-center justify-center gap-2 cursor-pointer transition-all"
        >
          <span>Submit Verified Experience</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      );
    }

    if (task.exam_required && !prereqs.assessment_met && nextUnpassedTopic) {
      const attemptsUsed = Number(nextUnpassedTopic.attempts_used || 0);
      const maxAttempts = Number(nextUnpassedTopic.max_attempts || 3);
      const isLocked = attemptsUsed >= maxAttempts;

      if (isLocked) {
        const latestRetake = retakeRequests.find(
          (rr) => rr.topic_id === nextUnpassedTopic.topic_id
        );
        if (latestRetake?.status === 'PENDING') {
          return (
            <div className="p-3 rounded-xl bg-indigo-950/50 border border-indigo-500/35 text-xs text-indigo-200 text-center font-semibold">
              Retake Request Pending Officer Review
            </div>
          );
        }
        return (
          <button
            type="button"
            onClick={() => {
              setRetakeError(null);
              setRetakeReason('');
              setRetakeTopic(nextUnpassedTopic);
            }}
            className="w-full py-2.5 px-4 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-semibold text-xs border border-amber-400/40 flex items-center justify-center gap-2 cursor-pointer transition-all"
          >
            <span>Request Assessment Retake</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        );
      }

      const actionLabel =
        nextUnpassedTopic.status === 'In Progress'
          ? `Continue: ${nextUnpassedTopic.topic_name}`
          : nextUnpassedTopic.status === 'Failed'
            ? `Retake: ${nextUnpassedTopic.topic_name}`
            : `Start Assessment: ${nextUnpassedTopic.topic_name}`;

      return (
        <button
          type="button"
          onClick={() =>
            navigate(`/agent/assessment/${task.task_id}?topicId=${nextUnpassedTopic.topic_id}`)
          }
          className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#2942d9] to-[#5a6ef0] hover:brightness-110 text-white font-semibold text-xs shadow-[0_0_20px_rgba(70,93,235,0.35)] flex items-center justify-center gap-2 cursor-pointer transition-all"
        >
          <span className="truncate">{actionLabel}</span>
          <ArrowRight className="w-3.5 h-3.5 shrink-0" />
        </button>
      );
    }

    return (
      <button
        type="button"
        disabled
        className="w-full py-2.5 px-4 rounded-xl bg-[#12192e] text-slate-400 font-semibold text-xs border border-[#232f52] cursor-not-allowed"
      >
        Prerequisites Pending
      </button>
    );
  };

  return (
    <div className="min-h-screen bg-[#070b14] text-[#e8ebf7] flex flex-col font-sans relative selection:bg-[#5a69f0]/40 selection:text-white">
      {/* Ambient background glows */}
      <div className="fixed inset-0 pointer-events-none z-0">
        <div className="absolute top-0 left-1/4 w-[600px] h-[400px] bg-indigo-600/6 blur-[140px] rounded-full" />
        <div className="absolute top-1/3 right-10 w-[500px] h-[350px] bg-blue-500/5 blur-[130px] rounded-full" />
      </div>

      {/* Top Navigation Bar */}
      <header className="h-16 bg-[#080d1a]/95 border-b border-[#1b2542] px-4 sm:px-8 flex items-center justify-between shrink-0 sticky top-0 z-30 backdrop-blur-md">
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          <Link
            to="/dashboard"
            className="flex items-center gap-2.5 text-white hover:text-indigo-300 transition-colors shrink-0"
          >
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#4b5bd8] to-[#6f7dff] flex items-center justify-center p-1.5 shadow-lg shadow-indigo-500/25 shrink-0">
              <svg viewBox="0 0 28 28" fill="none" className="w-full h-full text-white" aria-hidden="true">
                <path
                  d="M6 8V18C6 20.2091 7.79086 22 10 22H20"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
                <path
                  d="M10 17L15 13L21 16"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="10" cy="17" r="2.2" fill="currentColor" />
                <circle cx="15" cy="13" r="2.2" fill="currentColor" />
                <circle cx="21" cy="16" r="2.2" fill="currentColor" />
              </svg>
            </div>
            <span className="font-sora text-base font-bold text-white tracking-tight">
              VerifyMesh
            </span>
          </Link>

          <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500 truncate">
            <span>/</span>
            <Link to="/dashboard?tab=available" className="hover:text-slate-300 transition-colors">
              Opportunities
            </Link>
            <span>/</span>
            <span className="font-semibold text-slate-300 truncate">
              {task.title || task.task_name}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <NotificationBell />
          <button
            type="button"
            onClick={() => navigate('/dashboard?tab=available')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-300 hover:text-white bg-[#151f38]/60 hover:bg-[#151f38] border border-[#1e2a4a] transition-all cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Opportunities</span>
          </button>
          <div
            className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 text-white font-bold text-xs flex items-center justify-center shadow-xs"
            title={cleanName}
          >
            {initials}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 py-8 px-4 sm:px-6 lg:px-8 max-w-6xl w-full mx-auto space-y-6 relative z-10">
        {/* Hero Specification Header Card */}
        <section className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 sm:p-7 shadow-xl space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="space-y-2 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                {task.category && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-indigo-950/60 text-indigo-300 border border-indigo-500/35">
                    {task.category}
                  </span>
                )}
                {task.employer_name && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#12192e] text-slate-200 border border-[#23315c] inline-flex items-center gap-1">
                    <Building className="w-3 h-3 text-slate-400" aria-hidden="true" />
                    {task.employer_name}
                  </span>
                )}
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#12192e] text-slate-300 border border-[#23315c] inline-flex items-center gap-1">
                  <ArrangementIcon className="w-3 h-3 text-slate-400" aria-hidden="true" />
                  {task.work_arrangement || 'Remote'}
                  {task.location ? ` • ${task.location}` : ''}
                </span>
              </div>

              <h1 className="font-sora text-2xl sm:text-3xl font-bold text-white tracking-tight leading-snug">
                {task.title || task.task_name}
              </h1>
            </div>

            <div className="shrink-0">
              <ApplicationStateBadge
                state={task.state}
                applicationStatus={task.application_status}
                canApply={task.can_apply}
              />
            </div>
          </div>

          {/* Key Summary Metrics Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-[#1b2542]">
            <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a]">
              <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5">
                <DollarSign className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                Compensation
              </span>
              <span className="text-sm font-bold text-white mt-1 block">
                {task.payout || 'Compensation TBD'}
              </span>
              {task.payment_frequency && (
                <span className="text-[11px] text-slate-400 mt-0.5 block">
                  {task.payment_frequency}
                </span>
              )}
            </div>

            <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a]">
              <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-indigo-400" aria-hidden="true" />
                Positions Available
              </span>
              <span className="text-sm font-bold text-white mt-1 block">
                {remainingPositions > 0
                  ? `${remainingPositions} of ${task.positions_count || 1} Open`
                  : `0 of ${task.positions_count || 1} Open (Filled)`}
              </span>
              <span className="text-[11px] text-slate-400 mt-0.5 block">
                {task.assigned_count || 0} agent(s) currently assigned
              </span>
            </div>

            {task.expected_duration && (
              <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a]">
                <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                  Duration
                </span>
                <span className="text-sm font-bold text-white mt-1 block">
                  {task.expected_duration}
                </span>
                {startFormatted && (
                  <span className="text-[11px] text-slate-400 mt-0.5 block">
                    Starts {startFormatted}
                  </span>
                )}
              </div>
            )}

            {deadlineFormatted && (
              <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a]">
                <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-purple-400" aria-hidden="true" />
                  Application Deadline
                </span>
                <span
                  className={`text-sm font-bold mt-1 block ${
                    isDeadlinePassed ? 'text-rose-400' : 'text-white'
                  }`}
                >
                  {deadlineFormatted}
                </span>
                <span className="text-[11px] text-slate-400 mt-0.5 block">
                  {isDeadlinePassed ? 'Deadline passed' : 'Open for qualified applicants'}
                </span>
              </div>
            )}
          </div>
        </section>

        {/* Two-Column Body: Specification (Left) + Readiness & Actions (Right) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT MAIN COLUMN */}
          <div className="lg:col-span-8 space-y-6">
            {/* 1. Opportunity Overview & Role Purpose */}
            <section className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 shadow-xl space-y-4">
              <div className="flex items-center gap-2 border-b border-[#1b2542] pb-3">
                <Briefcase className="w-4 h-4 text-indigo-400" aria-hidden="true" />
                <h2 className="font-sora text-base font-bold text-white">
                  Opportunity Overview
                </h2>
              </div>

              {task.role_purpose && (
                <div className="p-4 rounded-xl bg-indigo-950/25 border border-indigo-500/30 space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-300 block">
                    Role Purpose
                  </span>
                  <p className="text-sm text-slate-100 leading-relaxed">{task.role_purpose}</p>
                </div>
              )}

              <div className="space-y-1.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Task Description
                </h3>
                <p className="text-sm text-slate-200 leading-relaxed whitespace-pre-line break-words">
                  {task.description}
                </p>
              </div>

              {(task.intended_outcome || task.target_stakeholders) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  {task.intended_outcome && (
                    <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a] space-y-1">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
                        Intended Outcome
                      </span>
                      <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                        {task.intended_outcome}
                      </p>
                    </div>
                  )}
                  {task.target_stakeholders && (
                    <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a] space-y-1">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
                        Target Customers / Stakeholders
                      </span>
                      <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                        {task.target_stakeholders}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* 2. Key Responsibilities */}
            {Array.isArray(task.responsibilities) && task.responsibilities.length > 0 && (
              <section className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 shadow-xl space-y-4">
                <div className="flex items-center gap-2 border-b border-[#1b2542] pb-3">
                  <ListChecks className="w-4 h-4 text-cyan-400" aria-hidden="true" />
                  <h2 className="font-sora text-base font-bold text-white">
                    Key Responsibilities
                  </h2>
                </div>
                <ul className="space-y-2.5">
                  {task.responsibilities.map((resp, idx) => (
                    <li
                      key={`resp-${idx}`}
                      className="flex items-start gap-3 p-3 rounded-xl bg-[#0d1428] border border-[#1e2a4a] text-sm text-slate-200"
                    >
                      <span className="w-5 h-5 rounded-md bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                        {idx + 1}
                      </span>
                      <span className="leading-relaxed">{resp}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* 3. Expected Deliverables & Measurable Targets */}
            {((Array.isArray(task.deliverables_structured) &&
              task.deliverables_structured.length > 0) ||
              legacyDeliverablesLines.length > 0) && (
              <section className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 shadow-xl space-y-4">
                <div className="flex items-center gap-2 border-b border-[#1b2542] pb-3">
                  <Target className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                  <h2 className="font-sora text-base font-bold text-white">
                    Expected Deliverables &amp; Targets
                  </h2>
                </div>

                {Array.isArray(task.deliverables_structured) &&
                task.deliverables_structured.length > 0 ? (
                  <div className="space-y-3">
                    {task.deliverables_structured.map((deliv, idx) => {
                      const hasQuantity =
                        deliv.target_quantity !== null &&
                        deliv.target_quantity !== undefined &&
                        deliv.target_quantity !== '';
                      const targetBits = [
                        hasQuantity ? deliv.target_quantity : null,
                        deliv.measurement_unit || null,
                        deliv.reporting_period || null,
                      ]
                        .filter(Boolean)
                        .join(' ');

                      return (
                        <div
                          key={`deliv-${idx}`}
                          className="p-4 rounded-xl bg-[#0d1428] border border-[#1e2a4a] space-y-2"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <p className="text-sm font-semibold text-white leading-snug">
                              {deliv.description}
                            </p>
                            {targetBits && (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-950/60 text-emerald-300 border border-emerald-500/35 shrink-0 self-start sm:self-auto">
                                Target: {targetBits}
                              </span>
                            )}
                          </div>
                          {deliv.notes && (
                            <p className="text-xs text-slate-400 leading-relaxed">{deliv.notes}</p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <ul className="space-y-2">
                    {legacyDeliverablesLines.map((line, idx) => (
                      <li
                        key={`legacy-deliv-${idx}`}
                        className="flex items-start gap-2.5 p-3 rounded-xl bg-[#0d1428] border border-[#1e2a4a] text-sm text-slate-200"
                      >
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {/* 4. Skills & Tools */}
            {(mandatorySkills.length > 0 ||
              preferredSkills.length > 0 ||
              (Array.isArray(task.tools_and_resources) &&
                task.tools_and_resources.length > 0)) && (
              <section className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 shadow-xl space-y-5">
                <div className="flex items-center gap-2 border-b border-[#1b2542] pb-3">
                  <Sparkles className="w-4 h-4 text-violet-400" aria-hidden="true" />
                  <h2 className="font-sora text-base font-bold text-white">
                    Skills, Competencies &amp; Tools
                  </h2>
                </div>

                {mandatorySkills.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-300">
                      Required Skills &amp; Competencies
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      {mandatorySkills.map((skill) => (
                        <span
                          key={`req-skill-${skill}`}
                          className="px-3 py-1 rounded-xl bg-indigo-950/60 text-indigo-200 border border-indigo-500/40 text-xs font-semibold"
                        >
                          {skill}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {preferredSkills.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      Preferred / Recommended Skills
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      {preferredSkills.map((skill) => (
                        <span
                          key={`pref-skill-${skill}`}
                          className="px-3 py-1 rounded-xl bg-[#0d1428] text-slate-300 border border-[#23315c] text-xs font-medium"
                        >
                          {skill}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {Array.isArray(task.tools_and_resources) &&
                  task.tools_and_resources.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-[#1b2542]">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                        <Wrench className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                        Tools &amp; Resources
                      </h3>
                      <div className="flex flex-wrap gap-2">
                        {task.tools_and_resources.map((tool) => (
                          <span
                            key={`tool-${tool}`}
                            className="px-3 py-1 rounded-xl bg-amber-950/35 text-amber-200 border border-amber-500/35 text-xs font-medium"
                          >
                            {tool}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
              </section>
            )}

            {/* 5. Work Arrangement, Schedule & Compensation Terms */}
            <section className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 shadow-xl space-y-4">
              <div className="flex items-center gap-2 border-b border-[#1b2542] pb-3">
                <CalendarClock className="w-4 h-4 text-sky-400" aria-hidden="true" />
                <h2 className="font-sora text-base font-bold text-white">
                  Work Arrangement, Schedule &amp; Compensation Terms
                </h2>
              </div>

              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a]">
                  <dt className="text-slate-400 font-medium">Work Arrangement</dt>
                  <dd className="text-sm font-bold text-white mt-0.5">
                    {task.work_arrangement || 'Remote'}
                  </dd>
                </div>

                {task.location && (
                  <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a]">
                    <dt className="text-slate-400 font-medium">Location / Region</dt>
                    <dd className="text-sm font-bold text-white mt-0.5">{task.location}</dd>
                  </div>
                )}

                {task.working_hours && (
                  <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a]">
                    <dt className="text-slate-400 font-medium">Expected Working Hours</dt>
                    <dd className="text-sm font-bold text-white mt-0.5">{task.working_hours}</dd>
                  </div>
                )}

                {task.expected_duration && (
                  <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a]">
                    <dt className="text-slate-400 font-medium">Expected Duration</dt>
                    <dd className="text-sm font-bold text-white mt-0.5">
                      {task.expected_duration}
                    </dd>
                  </div>
                )}

                {startFormatted && (
                  <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a]">
                    <dt className="text-slate-400 font-medium">Start Date</dt>
                    <dd className="text-sm font-bold text-white mt-0.5">{startFormatted}</dd>
                  </div>
                )}

                {deadlineFormatted && (
                  <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a]">
                    <dt className="text-slate-400 font-medium">Application Deadline</dt>
                    <dd className="text-sm font-bold text-white mt-0.5">{deadlineFormatted}</dd>
                  </div>
                )}

                <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a]">
                  <dt className="text-slate-400 font-medium">Compensation Structure</dt>
                  <dd className="text-sm font-bold text-emerald-300 mt-0.5">
                    {task.payout || task.payment_type || 'Compensation TBD'}
                  </dd>
                </div>

                {task.payment_frequency && (
                  <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a]">
                    <dt className="text-slate-400 font-medium">Payment Frequency</dt>
                    <dd className="text-sm font-bold text-white mt-0.5">
                      {task.payment_frequency}
                    </dd>
                  </div>
                )}

                {task.payment_terms && (
                  <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a] sm:col-span-2">
                    <dt className="text-slate-400 font-medium">Payment Terms</dt>
                    <dd className="text-sm font-semibold text-white mt-0.5">
                      {task.payment_terms}
                    </dd>
                  </div>
                )}

                {task.work_conditions && (
                  <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a] sm:col-span-2">
                    <dt className="text-slate-400 font-medium">Additional Work Conditions</dt>
                    <dd className="text-xs sm:text-sm text-slate-200 mt-1 leading-relaxed whitespace-pre-line break-words">
                      {task.work_conditions}
                    </dd>
                  </div>
                )}
              </dl>
            </section>

            {/* 6. Personalized Qualification & Eligibility Requirements (omitted once formally assigned) */}
            {isAssigned ? (
              <section className="bg-[#0b1020] rounded-2xl border border-emerald-500/35 p-6 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="font-sora text-base font-bold text-white">
                      Eligibility Verified Prior to Assignment
                    </h2>
                    <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                      You have been formally assigned to this task. Pre-application qualification gates are complete — view your Assignment Details page for instructions and schedule.
                    </p>
                  </div>
                </div>
                {task.assignment_id && (
                  <button
                    type="button"
                    onClick={() => navigate(`/assignments/${task.assignment_id}`)}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#2942d9] to-[#5a6ef0] hover:brightness-110 text-white font-semibold text-xs flex items-center gap-1.5 shrink-0 cursor-pointer transition-all"
                  >
                    <span>View Assignment Details</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </section>
            ) : (
            <section className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 shadow-xl space-y-5">
              <div className="flex items-center justify-between gap-2 border-b border-[#1b2542] pb-3 flex-wrap">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-indigo-400" aria-hidden="true" />
                  <h2 className="font-sora text-base font-bold text-white">
                    Qualification &amp; Eligibility Requirements
                  </h2>
                </div>
                <span className="text-[11px] text-slate-400">
                  Evaluated deterministically from your verified records
                </span>
              </div>

              {/* A. Assessment Topics & Thresholds */}
              <div className="p-4 rounded-xl bg-[#0d1428] border border-[#1e2a4a] space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      Task Assessment Topics
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {!task.exam_required
                        ? 'No competency assessment is required for this task.'
                        : task.topics_total
                          ? `${task.topics_passed_count ?? 0} of ${task.topics_total} required topic(s) satisfied.`
                          : `Minimum passing score: ${task.exam_passing_score ?? 70}%`}
                    </p>
                  </div>
                  <StatusPill
                    status={
                      !task.exam_required
                        ? 'Not Required'
                        : prereqs.assessment_status ||
                          (prereqs.assessment_met ? 'Passed' : task.exam_status || 'Not Started')
                    }
                  />
                </div>

                {task.exam_required && requiredTopics.length > 0 && (
                  <div className="space-y-2.5 pt-2 border-t border-[#1b2542]">
                    {requiredTopics.map((rt) => {
                      const threshold = rt.passing_threshold ?? rt.passing_score ?? 70;
                      const latestScore = rt.latest_score ?? rt.score;
                      const attemptsUsed = Number(rt.attempts_used || 0);
                      const maxAttempts = Number(rt.max_attempts || 3);
                      const isLocked = rt.status !== 'Passed' && attemptsUsed >= maxAttempts;
                      const latestRetake = retakeRequests.find(
                        (rr) => rr.topic_id === rt.topic_id
                      );

                      return (
                        <div
                          key={rt.topic_id}
                          className="p-3.5 rounded-xl bg-[#080d1a] border border-[#1b2542] space-y-2.5"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-bold text-white">
                                  {rt.topic_name || rt.name}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                    rt.is_mandatory === false
                                      ? 'bg-slate-800/80 text-slate-300 border-slate-600/40'
                                      : 'bg-purple-950/60 text-purple-300 border-purple-500/40'
                                  }`}
                                >
                                  {rt.is_mandatory === false ? 'Recommended' : 'Mandatory'}
                                </span>
                              </div>
                              {rt.description && (
                                <p className="text-xs text-slate-400 leading-relaxed">
                                  {rt.description}
                                </p>
                              )}
                            </div>

                            <StatusPill
                              status={rt.status}
                              suffix={
                                latestScore != null && (rt.status === 'Passed' || rt.status === 'Failed')
                                  ? `${latestScore}%`
                                  : null
                              }
                            />
                          </div>

                          <div className="flex items-center justify-between gap-3 flex-wrap pt-2 border-t border-[#151f38] text-[11px]">
                            <div className="flex items-center gap-3 flex-wrap text-slate-400">
                              <span>
                                Passing Threshold:{' '}
                                <strong className="text-slate-200">{threshold}%</strong>
                              </span>
                              {rt.estimated_minutes && (
                                <span>~{rt.estimated_minutes} mins</span>
                              )}
                              <span>
                                Attempts: {attemptsUsed}/{maxAttempts}
                              </span>
                            </div>

                            {rt.status !== 'Passed' && (
                              isLocked ? (
                                latestRetake?.status === 'PENDING' ? (
                                  <span className="text-indigo-300 font-semibold">
                                    Retake Request Pending
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRetakeError(null);
                                      setRetakeReason('');
                                      setRetakeTopic(rt);
                                    }}
                                    className="px-3 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/40 font-semibold cursor-pointer transition-colors"
                                  >
                                    Request Retake
                                  </button>
                                )
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    navigate(`/agent/assessment/${task.task_id}?topicId=${rt.topic_id}`)
                                  }
                                  className="px-3 py-1 rounded-lg bg-indigo-600/25 hover:bg-indigo-600/40 text-indigo-200 border border-indigo-500/50 font-semibold flex items-center gap-1 cursor-pointer transition-colors"
                                >
                                  <span>
                                    {rt.status === 'In Progress'
                                      ? 'Resume Assessment'
                                      : rt.status === 'Failed'
                                        ? 'Retake Topic'
                                        : 'Start Assessment'}
                                  </span>
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                              )
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* B. Certifications & C. Work Experience */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Certification Requirements */}
                <div className="p-4 rounded-xl bg-[#0d1428] border border-[#1e2a4a] flex flex-col justify-between gap-3">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                          <Award className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                          Certification Requirements
                        </h3>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Must be verified and active before applying.
                        </p>
                      </div>
                      <StatusPill
                        status={prereqs.certification_status || (certChecks.length === 0 ? 'Not Required' : 'Missing')}
                      />
                    </div>

                    {certChecks.length > 0 ? (
                      <ul className="space-y-2">
                        {certChecks.map((cert) => (
                          <li
                            key={cert.certification_id || cert.certification_name}
                            className="p-2.5 rounded-lg bg-[#080d1a] border border-[#1b2542] flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="font-semibold text-white">
                              {cert.certification_name}
                            </span>
                            <StatusPill status={cert.status} />
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-slate-400">
                        No mandatory certification required for this opportunity.
                      </p>
                    )}
                  </div>

                  {certChecks.length > 0 && !prereqs.certification_met && (
                    <button
                      type="button"
                      onClick={() => navigate('/profile?tab=certifications')}
                      className="w-full py-2 px-3 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/35 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <span>Upload / Manage Certifications</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Work Experience Requirements */}
                <div className="p-4 rounded-xl bg-[#0d1428] border border-[#1e2a4a] flex flex-col justify-between gap-3">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                          <Briefcase className="w-4 h-4 text-indigo-400" aria-hidden="true" />
                          Work Experience
                        </h3>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Supervisor-verified work history only.
                        </p>
                      </div>
                      <StatusPill
                        status={
                          prereqs.experience_status ||
                          (Number(task.minimum_experience_months || 0) <= 0
                            ? 'Not Required'
                            : prereqs.experience_met
                              ? 'Verified'
                              : 'Insufficient')
                        }
                      />
                    </div>

                    <div className="p-3 rounded-lg bg-[#080d1a] border border-[#1b2542] space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400">Minimum Required</span>
                        <span className="font-bold text-white">
                          {Number(task.minimum_experience_months || 0) > 0
                            ? `${task.minimum_experience_months} months`
                            : 'None required'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400">Your Verified Tenure</span>
                        <span className="font-bold text-white">
                          {prereqs.agent_experience_months ?? 0} months
                        </span>
                      </div>
                    </div>
                  </div>

                  {Number(task.minimum_experience_months || 0) > 0 && !prereqs.experience_met && (
                    <button
                      type="button"
                      onClick={() => navigate('/profile?tab=experience')}
                      className="w-full py-2 px-3 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/35 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <span>Add / Manage Work Experience</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </section>
            )}
          </div>

          {/* RIGHT STICKY SIDEBAR: READINESS SUMMARY & NEXT ACTION */}
          <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-24">
            <section className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 shadow-xl space-y-5">
              <div className="space-y-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-400 block">
                  {isAssigned ? 'Formal Assignment' : 'Personalized Readiness'}
                </span>
                <h2 className="font-sora text-lg font-bold text-white">
                  {isAssigned ? 'Assigned Task Status' : 'Application Readiness Summary'}
                </h2>
              </div>

              {!isAssigned && (
                <>
                  {/* Overall Readiness Bar */}
                  {readinessSummary.total > 0 && (
                    <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a] space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-300">
                          {readinessSummary.met} of {readinessSummary.total} Requirements Met
                        </span>
                        <span className="font-bold text-white">{readinessSummary.pct}%</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-[#151f38] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            readinessSummary.met === readinessSummary.total
                              ? 'bg-emerald-500'
                              : 'bg-indigo-500'
                          }`}
                          style={{ width: `${readinessSummary.pct}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Pillar Checklist */}
                  <div className="space-y-2.5">
                    {readinessSummary.pillars.length > 0 ? (
                      readinessSummary.pillars.map((pillar) => (
                        <div
                          key={pillar.key}
                          className="p-3 rounded-xl bg-[#0d1428] border border-[#1e2a4a] flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">{pillar.label}</p>
                            <p className="text-[11px] text-slate-400 truncate">{pillar.detail}</p>
                          </div>
                          <StatusPill status={pillar.status} />
                        </div>
                      ))
                    ) : (
                      <div className="p-3 rounded-xl bg-[#0d1428] border border-[#1e2a4a] text-xs text-slate-300">
                        No mandatory experience, certification, or assessment prerequisites apply.
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* Deterministic Blocking Reason or Ready Banner */}
              {!hasApplied && !canApply && task.blocking_reason && (
                <div className="p-3.5 rounded-xl bg-amber-950/40 border border-amber-500/35 space-y-1">
                  <div className="flex items-center gap-2 text-amber-300 font-semibold text-xs">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>Next Step Required</span>
                  </div>
                  <p className="text-xs text-amber-200/90 leading-relaxed">
                    {task.blocking_reason}
                  </p>
                </div>
              )}

              {!hasApplied && canApply && (
                <div className="p-3.5 rounded-xl bg-emerald-950/35 border border-emerald-500/35 text-xs text-emerald-300 flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    All mandatory qualifications are satisfied. You are eligible to apply for this opportunity.
                  </span>
                </div>
              )}

              {/* Action Controls */}
              <div className="pt-1 border-t border-[#1b2542]">
                {renderPrimaryActionControl()}
              </div>
            </section>
          </aside>
        </div>
      </main>

      {/* Native <dialog> Retake Appeal Modal */}
      <dialog
        ref={retakeDialogRef}
        closedby="any"
        aria-labelledby="retake-dialog-title"
        onCancel={() => {
          if (!isSubmittingRetake) setRetakeTopic(null);
        }}
        onClose={() => {
          if (!isSubmittingRetake) setRetakeTopic(null);
        }}
        className="m-auto w-full max-w-md rounded-2xl bg-[#0d1428] border border-[#2b3a67] p-6 text-white shadow-2xl backdrop:bg-black/75 backdrop:backdrop-blur-sm"
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#1b2542]">
          <div>
            <h1 id="retake-dialog-title" className="text-base font-bold font-sora text-white">
              Request Assessment Retake
            </h1>
            {retakeTopic && (
              <p className="text-xs text-slate-400 mt-0.5">
                Topic:{' '}
                <strong className="text-indigo-300">
                  {retakeTopic.topic_name || retakeTopic.name}
                </strong>
              </p>
            )}
          </div>
          <button
            type="button"
            aria-label="Close modal"
            onClick={() => !isSubmittingRetake && setRetakeTopic(null)}
            className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmitRetake} className="mt-4 space-y-3">
          <div>
            <label
              htmlFor="retake-reason-input"
              className="block text-xs font-semibold text-slate-300 mb-1"
            >
              Reason / Appeal Details <span className="text-rose-400">*</span>
            </label>
            <textarea
              id="retake-reason-input"
              rows={3}
              required
              minLength={10}
              placeholder="Explain why you need an additional attempt (minimum 10 characters)..."
              value={retakeReason}
              onChange={(e) => setRetakeReason(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#080d1a] border border-[#1e2a4a] text-white placeholder:text-slate-500 text-xs focus:outline-none focus:border-indigo-500"
            />
          </div>

          {retakeError && (
            <p className="text-xs text-rose-400 flex items-center gap-1">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              {retakeError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={isSubmittingRetake}
              onClick={() => setRetakeTopic(null)}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white hover:bg-[#151f38] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmittingRetake}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-[#2942d9] to-[#5a6ef0] text-white cursor-pointer disabled:opacity-50"
            >
              {isSubmittingRetake ? 'Submitting...' : 'Submit Request'}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
};
