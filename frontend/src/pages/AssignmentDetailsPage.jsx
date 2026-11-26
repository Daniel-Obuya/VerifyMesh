import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Building,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Clock,
  DollarSign,
  FileText,
  Globe,
  ListChecks,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  Sparkles,
  Target,
  UserCheck,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { competencyService } from '../services/competencyService';
import { NotificationBell } from '../components/dashboard/NotificationBell';
import { formatDateDisplay } from '../utils/taskStatusUtils';

const formatAssignmentCompensation = (source) => {
  if (!source) return 'Not specified';
  if (source.payout) return source.payout;
  const curr = (source.currency || 'KES').toUpperCase();
  const payType = source.payment_type || 'Fixed Budget';
  if (payType === 'Hourly' && source.hourly_rate_min != null) {
    const min = Number(source.hourly_rate_min);
    const max = source.hourly_rate_max != null ? Number(source.hourly_rate_max) : null;
    if (max && max > min) {
      return `${curr} ${min.toLocaleString()} - ${max.toLocaleString()} / hr`;
    }
    return `${curr} ${min.toLocaleString()} / hr`;
  }
  if (payType === 'Fixed Budget' && source.fixed_budget != null) {
    return `${curr} ${Number(source.fixed_budget).toLocaleString()} (Fixed Budget)`;
  }
  if (source.compensation_amount != null) {
    return `${curr} ${Number(source.compensation_amount).toLocaleString()}`;
  }
  return 'Not specified';
};

export const AssignmentDetailsPage = () => {
  const { assignmentId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [assignment, setAssignment] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [isOrigSpecOpen, setIsOrigSpecOpen] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const loadDetail = async () => {
      if (!assignmentId) {
        if (!cancelled) {
          setLoadError('Invalid assignment identifier.');
          setIsLoading(false);
        }
        return;
      }

      if (!cancelled) {
        setIsLoading(true);
        setLoadError(null);
      }

      try {
        const res = await competencyService.getAgentAssignmentDetail(assignmentId);
        if (!cancelled) {
          if (res?.success && res.data) {
            setAssignment(res.data);
          } else {
            setLoadError(res?.error || 'Assignment details could not be loaded.');
          }
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            err?.data?.error ||
              err?.message ||
              'You do not have access to this assignment or it was not found.'
          );
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    loadDetail();
    return () => {
      cancelled = true;
    };
  }, [assignmentId]);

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

  const origSpec = useMemo(() => {
    if (!assignment) return {};
    const snap = assignment.original_task_specification;
    return snap && typeof snap === 'object' ? snap : {};
  }, [assignment]);

  const responsibilities = useMemo(() => {
    if (Array.isArray(origSpec.responsibilities) && origSpec.responsibilities.length > 0) {
      return origSpec.responsibilities;
    }
    return Array.isArray(assignment?.responsibilities) ? assignment.responsibilities : [];
  }, [origSpec, assignment]);

  const structuredDeliverables = useMemo(() => {
    if (
      Array.isArray(origSpec.deliverables_structured) &&
      origSpec.deliverables_structured.length > 0
    ) {
      return origSpec.deliverables_structured;
    }
    return Array.isArray(assignment?.deliverables_structured)
      ? assignment.deliverables_structured
      : [];
  }, [origSpec, assignment]);

  const legacyDeliverablesLines = useMemo(() => {
    const raw = origSpec.deliverables || assignment?.deliverables;
    if (!raw) return [];
    return String(raw)
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*[-*•]\s*/, '').trim())
      .filter(Boolean);
  }, [origSpec, assignment]);

  const { mandatorySkills, preferredSkills } = useMemo(() => {
    const spec = origSpec.skills_specification || assignment?.skills_specification;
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
    const rawSkills = origSpec.required_skills || assignment?.required_skills;
    if (rawSkills) {
      return {
        mandatorySkills: String(rawSkills)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        preferredSkills: [],
      };
    }
    return { mandatorySkills: [], preferredSkills: [] };
  }, [origSpec, assignment]);

  const toolsAndResources = useMemo(() => {
    if (Array.isArray(origSpec.tools_and_resources) && origSpec.tools_and_resources.length > 0) {
      return origSpec.tools_and_resources;
    }
    return Array.isArray(assignment?.tools_and_resources) ? assignment.tools_and_resources : [];
  }, [origSpec, assignment]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#070b14] text-[#e8ebf7] flex items-center justify-center font-sans relative">
        <div className="fixed inset-0 pointer-events-none z-0">
          <div className="absolute top-0 left-1/4 w-[600px] h-[400px] bg-indigo-600/6 blur-[140px] rounded-full" />
          <div className="absolute top-1/3 right-10 w-[500px] h-[350px] bg-emerald-500/5 blur-[130px] rounded-full" />
        </div>
        <div className="text-center space-y-3 relative z-10">
          <div className="w-10 h-10 border-3 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-semibold text-slate-400">
            Loading confirmed assignment details...
          </p>
        </div>
      </div>
    );
  }

  if (loadError || !assignment) {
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
          <h1 className="text-lg font-bold font-sora text-white">Assignment Unavailable</h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            {loadError || 'This assignment could not be found.'}
          </p>
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="w-full py-2.5 bg-gradient-to-r from-[#2942d9] to-[#5a6ef0] hover:brightness-110 text-white text-xs font-semibold rounded-xl shadow-lg shadow-indigo-600/20 transition-all cursor-pointer"
          >
            Back to Dashboard
          </button>
        </div>
      </div>
    );
  }

  const status = assignment.assignment_status || 'ASSIGNED';
  const isCompleted = status === 'COMPLETED';
  const isCancelled = status === 'CANCELLED';

  const statusBadgeClass = isCompleted
    ? 'bg-indigo-950/70 text-indigo-300 border-indigo-500/40'
    : isCancelled
      ? 'bg-slate-900/70 text-slate-300 border-slate-600/50'
      : 'bg-emerald-950/70 text-emerald-400 border-emerald-500/40';

  const statusLabel = isCompleted
    ? 'Completed'
    : isCancelled
      ? 'Cancelled'
      : 'Assigned — Confirmed';

  const assignedDateFormatted = formatDateDisplay(assignment.assigned_at) || 'Not specified';
  const startDateFormatted = formatDateDisplay(assignment.start_date);
  const endDateFormatted = formatDateDisplay(assignment.end_date);
  const origStartDateFormatted = formatDateDisplay(origSpec.start_date);
  const completedDateFormatted = formatDateDisplay(assignment.completed_at);
  const cancelledDateFormatted = formatDateDisplay(assignment.cancelled_at);

  const scheduleDiffersFromOriginal = Boolean(
    origSpec.start_date &&
      assignment.start_date &&
      String(origSpec.start_date).split('T')[0] !== String(assignment.start_date).split('T')[0]
  );

  const arrangement = assignment.work_arrangement || origSpec.work_arrangement || 'Remote';
  const ArrangementIcon =
    arrangement === 'Hybrid' ? Building : arrangement === 'On-site' ? MapPin : Globe;
  const locationText = assignment.location || origSpec.location;
  const workingHours = assignment.working_hours || origSpec.working_hours;
  const durationText = assignment.expected_duration || origSpec.expected_duration || 'Not specified';
  const workConditions = assignment.work_conditions || origSpec.work_conditions;
  const compensationDisplay = formatAssignmentCompensation(assignment);
  const origCompensationDisplay = formatAssignmentCompensation(origSpec);
  const paymentFrequency = assignment.payment_frequency || origSpec.payment_frequency;
  const paymentTerms = assignment.payment_terms || origSpec.payment_terms;

  const contact = assignment.contact || {};
  const hasContactInfo = Boolean(contact.name || contact.email || contact.phone);
  const eligSnap = assignment.eligibility_snapshot || {};
  const asgTermsEntries =
    assignment.assignment_terms && typeof assignment.assignment_terms === 'object'
      ? Object.entries(assignment.assignment_terms).filter(
          ([, v]) => v !== null && v !== undefined && String(v).trim() !== ''
        )
      : [];

  return (
    <div className="min-h-screen bg-[#070b14] text-[#e8ebf7] flex flex-col font-sans relative selection:bg-[#5a69f0]/40 selection:text-white">
      {/* Ambient background glows */}
      <div className="fixed inset-0 pointer-events-none z-0">
        <div className="absolute top-0 left-1/4 w-[600px] h-[400px] bg-indigo-600/6 blur-[140px] rounded-full" />
        <div className="absolute top-1/3 right-10 w-[500px] h-[350px] bg-emerald-500/5 blur-[130px] rounded-full" />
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
            <Link to="/dashboard?tab=assigned" className="hover:text-slate-300 transition-colors">
              My Assigned Tasks
            </Link>
            <span>/</span>
            <span className="font-semibold text-slate-300 truncate">
              {assignment.title || assignment.task_name}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <NotificationBell />
          <button
            type="button"
            onClick={() => navigate('/dashboard?tab=assigned')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-300 hover:text-white bg-[#151f38]/60 hover:bg-[#151f38] border border-[#1e2a4a] transition-all cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Assigned Tasks</span>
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
        {/* A. Assignment Overview Hero Card */}
        <section className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 sm:p-7 shadow-xl space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="space-y-2 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                {assignment.assignment_reference && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold bg-[#12192e] text-emerald-300 border border-emerald-500/35">
                    {assignment.assignment_reference}
                  </span>
                )}
                {(assignment.category_name || assignment.category) && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-indigo-950/60 text-indigo-300 border border-indigo-500/35">
                    {assignment.category_name || assignment.category}
                  </span>
                )}
                {assignment.employer_name && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#12192e] text-slate-200 border border-[#23315c] inline-flex items-center gap-1">
                    <Building className="w-3 h-3 text-slate-400" aria-hidden="true" />
                    {assignment.employer_name}
                  </span>
                )}
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#12192e] text-slate-300 border border-[#23315c] inline-flex items-center gap-1">
                  <ArrangementIcon className="w-3 h-3 text-slate-400" aria-hidden="true" />
                  {arrangement}
                  {locationText ? ` • ${locationText}` : ''}
                </span>
              </div>

              <h1 className="font-sora text-2xl sm:text-3xl font-bold text-white tracking-tight leading-snug">
                {assignment.title || assignment.task_name}
              </h1>
            </div>

            <div className="shrink-0">
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${statusBadgeClass}`}
              >
                {isCancelled ? (
                  <XCircle className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                ) : (
                  <CheckCircle2
                    className={`w-3.5 h-3.5 ${isCompleted ? 'text-indigo-400' : 'text-emerald-400'}`}
                    aria-hidden="true"
                  />
                )}
                <span>{statusLabel}</span>
              </span>
            </div>
          </div>

          {/* Completion / Cancellation Lifecycle Notice */}
          {isCompleted && (
            <div className="p-3.5 rounded-xl bg-indigo-950/30 border border-indigo-500/35 text-xs text-indigo-200 flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-semibold text-white">
                  Assignment Completed{completedDateFormatted ? ` on ${completedDateFormatted}` : ''}
                </p>
                {assignment.completion_notes && (
                  <p className="text-slate-300 leading-relaxed">{assignment.completion_notes}</p>
                )}
              </div>
            </div>
          )}

          {isCancelled && (
            <div className="p-3.5 rounded-xl bg-amber-950/30 border border-amber-500/35 text-xs text-amber-200 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-semibold text-white">
                  Assignment Cancelled{cancelledDateFormatted ? ` on ${cancelledDateFormatted}` : ''}
                </p>
                {assignment.cancellation_reason && (
                  <p className="text-slate-300 leading-relaxed">{assignment.cancellation_reason}</p>
                )}
              </div>
            </div>
          )}

          {/* Key Overview Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-[#1b2542]">
            <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a]">
              <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5">
                <DollarSign className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                Compensation
              </span>
              <span className="text-sm font-bold text-white mt-1 block">
                {compensationDisplay}
              </span>
              {paymentFrequency && (
                <span className="text-[11px] text-slate-400 mt-0.5 block">
                  {paymentFrequency}
                </span>
              )}
            </div>

            <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a]">
              <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                Duration
              </span>
              <span className="text-sm font-bold text-white mt-1 block">
                {durationText}
              </span>
              <span className="text-[11px] text-slate-400 mt-0.5 block">
                {arrangement}{locationText ? ` • ${locationText}` : ''}
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a]">
              <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                Assignment Date
              </span>
              <span className="text-sm font-bold text-white mt-1 block">
                {assignedDateFormatted}
              </span>
              {assignment.assigned_by_name && (
                <span className="text-[11px] text-slate-400 mt-0.5 block truncate">
                  Assigned by {assignment.assigned_by_name}
                </span>
              )}
            </div>

            <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a]">
              <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-purple-400" aria-hidden="true" />
                Start Date
              </span>
              <span className="text-sm font-bold text-white mt-1 block">
                {startDateFormatted || 'Not specified'}
              </span>
              {endDateFormatted && (
                <span className="text-[11px] text-slate-400 mt-0.5 block">
                  Ends {endDateFormatted}
                </span>
              )}
            </div>
          </div>
        </section>

        {/* Two-Column Body: Assignment Details (Left) + Contact & Reference (Right) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT MAIN COLUMN */}
          <div className="lg:col-span-8 space-y-6">
            {/* F. Assignment Instructions */}
            <section className="bg-[#0b1020] rounded-2xl border border-emerald-500/35 p-6 shadow-xl space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-[#1b2542] pb-3 flex-wrap">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                  <h2 className="font-sora text-base font-bold text-white">
                    Assignment Instructions
                  </h2>
                </div>
                {assignment.assignment_reference && (
                  <span className="text-[11px] font-mono text-slate-400">
                    {assignment.assignment_reference}
                  </span>
                )}
              </div>

              {assignment.assignment_instructions ? (
                <div className="p-4 rounded-xl bg-emerald-950/20 border border-emerald-500/25">
                  <p className="text-sm text-slate-100 leading-relaxed whitespace-pre-line break-words">
                    {assignment.assignment_instructions}
                  </p>
                </div>
              ) : (
                <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                  No additional assignment-specific instructions were recorded by the Workforce Officer beyond the task specification below.
                </p>
              )}

              {scheduleDiffersFromOriginal && (
                <div className="p-3 rounded-xl bg-amber-950/25 border border-amber-500/30 text-xs text-amber-200">
                  <span className="font-semibold text-amber-300">Assignment Schedule Note:</span>{' '}
                  Confirmed assignment start date ({startDateFormatted}) differs from the original posting ({origStartDateFormatted}). The original task specification remains preserved below.
                </div>
              )}

              {asgTermsEntries.length > 0 && (
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  {asgTermsEntries.map(([key, val]) => (
                    <div key={key} className="p-3 rounded-xl bg-[#0d1428] border border-[#1e2a4a] text-xs">
                      <dt className="text-slate-400 font-medium capitalize">
                        {key.replace(/_/g, ' ')}
                      </dt>
                      <dd className="text-white font-semibold mt-0.5">{String(val)}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </section>

            {/* B. Responsibilities */}
            {responsibilities.length > 0 && (
              <section className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 shadow-xl space-y-4">
                <div className="flex items-center gap-2 border-b border-[#1b2542] pb-3">
                  <ListChecks className="w-4 h-4 text-cyan-400" aria-hidden="true" />
                  <h2 className="font-sora text-base font-bold text-white">
                    Responsibilities
                  </h2>
                </div>
                <ul className="space-y-2.5">
                  {responsibilities.map((resp, idx) => (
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

            {/* C. Expected Deliverables */}
            {(structuredDeliverables.length > 0 || legacyDeliverablesLines.length > 0) && (
              <section className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 shadow-xl space-y-4">
                <div className="flex items-center gap-2 border-b border-[#1b2542] pb-3">
                  <Target className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                  <h2 className="font-sora text-base font-bold text-white">
                    Expected Deliverables &amp; Performance Targets
                  </h2>
                </div>

                {structuredDeliverables.length > 0 ? (
                  <div className="space-y-3">
                    {structuredDeliverables.map((deliv, idx) => {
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

            {/* D. Compensation & E. Work Arrangement */}
            <section className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 shadow-xl space-y-4">
              <div className="flex items-center gap-2 border-b border-[#1b2542] pb-3">
                <CalendarClock className="w-4 h-4 text-sky-400" aria-hidden="true" />
                <h2 className="font-sora text-base font-bold text-white">
                  Compensation &amp; Work Arrangement
                </h2>
              </div>

              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a]">
                  <dt className="text-slate-400 font-medium">Compensation</dt>
                  <dd className="text-sm font-bold text-emerald-300 mt-0.5">
                    {compensationDisplay}
                  </dd>
                </div>

                <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a]">
                  <dt className="text-slate-400 font-medium">Compensation Type &amp; Currency</dt>
                  <dd className="text-sm font-bold text-white mt-0.5">
                    {assignment.payment_type || origSpec.payment_type || 'Fixed Budget'} ({(assignment.currency || origSpec.currency || 'KES').toUpperCase()})
                  </dd>
                </div>

                {paymentFrequency && (
                  <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a]">
                    <dt className="text-slate-400 font-medium">Payment Frequency</dt>
                    <dd className="text-sm font-bold text-white mt-0.5">{paymentFrequency}</dd>
                  </div>
                )}

                <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a]">
                  <dt className="text-slate-400 font-medium">Work Arrangement</dt>
                  <dd className="text-sm font-bold text-white mt-0.5">{arrangement}</dd>
                </div>

                {locationText && (
                  <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a]">
                    <dt className="text-slate-400 font-medium">Location</dt>
                    <dd className="text-sm font-bold text-white mt-0.5">{locationText}</dd>
                  </div>
                )}

                {workingHours && (
                  <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a]">
                    <dt className="text-slate-400 font-medium">Working Hours / Schedule</dt>
                    <dd className="text-sm font-bold text-white mt-0.5">{workingHours}</dd>
                  </div>
                )}

                <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a]">
                  <dt className="text-slate-400 font-medium">Duration</dt>
                  <dd className="text-sm font-bold text-white mt-0.5">{durationText}</dd>
                </div>

                <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a]">
                  <dt className="text-slate-400 font-medium">Start &amp; End Dates</dt>
                  <dd className="text-sm font-bold text-white mt-0.5">
                    {startDateFormatted || 'Start date not specified'}
                    {endDateFormatted ? ` — ${endDateFormatted}` : ''}
                  </dd>
                </div>

                {paymentTerms && (
                  <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a] sm:col-span-2">
                    <dt className="text-slate-400 font-medium">Payment Terms</dt>
                    <dd className="text-sm font-semibold text-white mt-0.5">{paymentTerms}</dd>
                  </div>
                )}

                {workConditions && (
                  <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a] sm:col-span-2">
                    <dt className="text-slate-400 font-medium">Work Conditions</dt>
                    <dd className="text-xs sm:text-sm text-slate-200 mt-1 leading-relaxed whitespace-pre-line break-words">
                      {workConditions}
                    </dd>
                  </div>
                )}
              </dl>
            </section>

            {/* H. Original Task Specification */}
            <section className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between gap-3 border-b border-[#1b2542] pb-3">
                <div className="flex items-center gap-2">
                  <Briefcase className="w-4 h-4 text-indigo-400" aria-hidden="true" />
                  <div>
                    <h2 className="font-sora text-base font-bold text-white">
                      Original Task Specification
                    </h2>
                    <p className="text-[11px] text-slate-400">
                      Preserved snapshot of the opportunity terms you applied for
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsOrigSpecOpen((prev) => !prev)}
                  className="px-2.5 py-1 rounded-lg bg-[#0d1428] border border-[#1e2a4a] text-xs font-semibold text-slate-300 hover:text-white inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <span>{isOrigSpecOpen ? 'Collapse' : 'Expand'}</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${isOrigSpecOpen ? 'rotate-180' : ''}`}
                  />
                </button>
              </div>

              {isOrigSpecOpen && (
                <div className="space-y-4 text-xs sm:text-sm">
                  {(origSpec.role_purpose || assignment.role_purpose) && (
                    <div className="p-3.5 rounded-xl bg-indigo-950/25 border border-indigo-500/30 space-y-1">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-300 block">
                        Role Purpose
                      </span>
                      <p className="text-slate-100 leading-relaxed">
                        {origSpec.role_purpose || assignment.role_purpose}
                      </p>
                    </div>
                  )}

                  {(origSpec.description || assignment.description) && (
                    <div className="space-y-1">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                        Task Description
                      </h3>
                      <p className="text-slate-200 leading-relaxed whitespace-pre-line break-words">
                        {origSpec.description || assignment.description}
                      </p>
                    </div>
                  )}

                  {(origSpec.intended_outcome || assignment.intended_outcome || origSpec.target_stakeholders || assignment.target_stakeholders) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {(origSpec.intended_outcome || assignment.intended_outcome) && (
                        <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a] space-y-1">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
                            Intended Outcome
                          </span>
                          <p className="text-xs text-slate-200 leading-relaxed">
                            {origSpec.intended_outcome || assignment.intended_outcome}
                          </p>
                        </div>
                      )}
                      {(origSpec.target_stakeholders || assignment.target_stakeholders) && (
                        <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a] space-y-1">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
                            Target Stakeholders
                          </span>
                          <p className="text-xs text-slate-200 leading-relaxed">
                            {origSpec.target_stakeholders || assignment.target_stakeholders}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {(mandatorySkills.length > 0 || preferredSkills.length > 0 || toolsAndResources.length > 0) && (
                    <div className="p-4 rounded-xl bg-[#0d1428] border border-[#1e2a4a] space-y-3">
                      {mandatorySkills.length > 0 && (
                        <div className="space-y-1.5">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                            Required Skills
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {mandatorySkills.map((skill) => (
                              <span
                                key={`orig-req-${skill}`}
                                className="px-2.5 py-1 rounded-lg bg-indigo-950/60 text-indigo-200 border border-indigo-500/40 text-xs font-semibold"
                              >
                                {skill}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {preferredSkills.length > 0 && (
                        <div className="space-y-1.5">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
                            Preferred Skills
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {preferredSkills.map((skill) => (
                              <span
                                key={`orig-pref-${skill}`}
                                className="px-2.5 py-1 rounded-lg bg-[#080d1a] text-slate-300 border border-[#23315c] text-xs font-medium"
                              >
                                {skill}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {toolsAndResources.length > 0 && (
                        <div className="space-y-1.5 pt-2 border-t border-[#1b2542]">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                            <Wrench className="w-3.5 h-3.5 text-amber-400" />
                            Tools &amp; Resources
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {toolsAndResources.map((tool) => (
                              <span
                                key={`orig-tool-${tool}`}
                                className="px-2.5 py-1 rounded-lg bg-amber-950/35 text-amber-200 border border-amber-500/35 text-xs font-medium"
                              >
                                {tool}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="space-y-0.5 text-slate-300">
                      <p>
                        Original Posting Compensation:{' '}
                        <strong className="text-white">{origCompensationDisplay}</strong>
                      </p>
                      {origStartDateFormatted && (
                        <p>
                          Original Posting Start Date:{' '}
                          <strong className="text-white">{origStartDateFormatted}</strong>
                        </p>
                      )}
                    </div>
                    <Link
                      to={`/tasks/${assignment.task_id}`}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-400 hover:text-indigo-300 hover:underline shrink-0"
                    >
                      <span>Open Task Specification Page</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* RIGHT STICKY SIDEBAR: G. CONTACT INFORMATION & ASSIGNMENT RECORD */}
          <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-24">
            {/* G. Contact Information */}
            <section className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 shadow-xl space-y-4">
              <div className="space-y-1 border-b border-[#1b2542] pb-3">
                <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-400 block">
                  Point of Contact
                </span>
                <h2 className="font-sora text-base font-bold text-white">
                  Workforce Officer &amp; Supervision
                </h2>
              </div>

              {hasContactInfo ? (
                <div className="space-y-3 text-xs">
                  {contact.name && (
                    <div className="p-3 rounded-xl bg-[#0d1428] border border-[#1e2a4a]">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                        Contact Person
                      </span>
                      <span className="text-sm font-bold text-white mt-0.5 block">
                        {contact.name}
                      </span>
                    </div>
                  )}

                  {contact.email && (
                    <a
                      href={`mailto:${contact.email}`}
                      className="p-3 rounded-xl bg-[#0d1428] border border-[#1e2a4a] hover:border-indigo-500/40 flex items-center gap-2.5 text-slate-200 hover:text-white transition-colors"
                    >
                      <Mail className="w-4 h-4 text-indigo-400 shrink-0" />
                      <span className="truncate">{contact.email}</span>
                    </a>
                  )}

                  {contact.phone && (
                    <a
                      href={`tel:${contact.phone}`}
                      className="p-3 rounded-xl bg-[#0d1428] border border-[#1e2a4a] hover:border-indigo-500/40 flex items-center gap-2.5 text-slate-200 hover:text-white transition-colors"
                    >
                      <Phone className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>{contact.phone}</span>
                    </a>
                  )}
                </div>
              ) : (
                <p className="text-xs text-slate-400 leading-relaxed">
                  No direct supervisor contact details were specified for this assignment. Please check your Workforce Officer&apos;s onboarding communication.
                </p>
              )}
            </section>

            {/* Assignment Record & Verified Eligibility Snapshot */}
            <section className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 shadow-xl space-y-4">
              <div className="space-y-1 border-b border-[#1b2542] pb-3">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400 block">
                  Assignment Record
                </span>
                <h2 className="font-sora text-base font-bold text-white">
                  Confirmation Summary
                </h2>
              </div>

              <dl className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-400">Reference</dt>
                  <dd className="font-mono font-bold text-white">
                    {assignment.assignment_reference || `Ref #${assignment.assignment_id}`}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-400">Status</dt>
                  <dd className="font-semibold text-emerald-300">{statusLabel}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-400">Assigned Date</dt>
                  <dd className="font-semibold text-white">{assignedDateFormatted}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-400">Start Date</dt>
                  <dd className="font-semibold text-white">{startDateFormatted || 'Not specified'}</dd>
                </div>
                {assignment.assigned_by_name && (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-400">Assigned By</dt>
                    <dd className="font-semibold text-white text-right">
                      {assignment.assigned_by_name}
                    </dd>
                  </div>
                )}
              </dl>

              {eligSnap?.all_mandatory_requirements_verified && (
                <div className="p-3.5 rounded-xl bg-emerald-950/30 border border-emerald-500/35 text-xs text-emerald-200 space-y-1">
                  <div className="flex items-center gap-2 font-semibold text-emerald-300">
                    <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>Stage 1 Eligibility Verified</span>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    All mandatory experience, certification, and assessment requirements were verified prior to formal assignment
                    {eligSnap.verified_at ? ` (${formatDateDisplay(eligSnap.verified_at)})` : ''}.
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={() => navigate('/dashboard?tab=assigned')}
                className="w-full py-2.5 px-4 rounded-xl bg-[#141d36] hover:bg-[#1c294d] border border-[#2b3c6e] text-slate-200 hover:text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to My Assigned Tasks</span>
              </button>
            </section>
          </aside>
        </div>
      </main>
    </div>
  );
};
