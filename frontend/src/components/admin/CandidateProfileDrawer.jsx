import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Star,
  Video,
  X,
} from 'lucide-react';

const formatMonthYear = (isoString) => {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
};

const formatRating = (val) => {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return null;
  return Number(val).toFixed(1);
};

const formatTopicState = (state) => {
  switch (state) {
    case 'NOT_ASSESSED':
      return 'Not assessed';
    case 'NOT_STARTED':
      return 'Not started';
    case 'IN_PROGRESS':
      return 'In progress';
    case 'ASSESSED_AND_PASSED':
    case 'PASSED':
      return 'Passed';
    case 'ASSESSED_AND_FAILED':
    case 'FAILED':
      return 'Failed';
    default:
      return state || 'Pending';
  }
};

export const CandidateProfileDrawer = ({
  applicant,
  task,
  isOpen,
  onClose,
  onShortlist,
  onReject,
  onSelectCandidate,
  onCompleteAssignment,
  onCancelAssignment,
  onScheduleLiveCheck,
  onCompleteLiveCheck,
  isActionLoading,
}) => {
  const [showLiveCheck, setShowLiveCheck] = useState(false);
  const [liveCheckAt, setLiveCheckAt] = useState('');
  const [liveCheckUrl, setLiveCheckUrl] = useState('');
  const [liveCheckNotes, setLiveCheckNotes] = useState('');

  const [activeFooterMode, setActiveFooterMode] = useState(null); // null | 'complete' | 'cancel' | 'reject'
  const [completionRating, setCompletionRating] = useState(5);
  const [completionNotes, setCompletionNotes] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [rejectReason, setRejectReason] = useState('');

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKey = (event) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen || !applicant) return null;

  const isEligible = Boolean(applicant.meets_prerequisites);
  const isAssigned = applicant.status === 'Assigned' && applicant.assignment_status === 'ASSIGNED';
  const isTerminal =
    applicant.status === 'Assigned' ||
    applicant.status === 'Rejected' ||
    applicant.status === 'Withdrawn';
  const remainingPositions =
    task?.remaining_positions ?? (task?.status === 'ACTIVE' ? 1 : 0);
  const canSelect =
    !isTerminal && isEligible && task?.status === 'ACTIVE' && remainingPositions > 0;

  const certsList = (applicant.certifications || [])
    .filter((c) => c.status === 'ACTIVE' || c.status === 'VERIFIED')
    .map((c) => c.certification_name);
  const requiredTopics = (applicant.topic_evaluations || []).filter(
    (t) => t.state && t.state !== 'NOT_REQUIRED'
  );
  const pastTasks = Array.isArray(applicant.past_tasks) ? applicant.past_tasks : [];
  const avgRatingStr = formatRating(applicant.average_rating);
  const suitabilityPercent =
    applicant.suitability_percent !== null && applicant.suitability_percent !== undefined
      ? Math.round(Number(applicant.suitability_percent))
      : null;

  const handleConfirmComplete = async (event) => {
    event.preventDefault();
    if (!applicant.assignment_id) return;
    await onCompleteAssignment(applicant.assignment_id, completionNotes, completionRating);
    setActiveFooterMode(null);
    setCompletionNotes('');
  };

  const handleConfirmCancel = async (event) => {
    event.preventDefault();
    if (!applicant.assignment_id) return;
    await onCancelAssignment(applicant.assignment_id, cancelReason);
    setActiveFooterMode(null);
    setCancelReason('');
  };

  const handleConfirmReject = async (event) => {
    event.preventDefault();
    await onReject(applicant.application_id, rejectReason);
    setActiveFooterMode(null);
    setRejectReason('');
  };

  const handleScheduleLiveSubmit = async (event) => {
    event.preventDefault();
    if (!liveCheckAt || !liveCheckUrl.trim()) return;
    await onScheduleLiveCheck(applicant.application_id, {
      scheduled_at: liveCheckAt,
      meeting_url: liveCheckUrl.trim(),
      notes: liveCheckNotes.trim() || undefined,
    });
    setLiveCheckAt('');
    setLiveCheckUrl('');
    setLiveCheckNotes('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      <aside
        className="w-full max-w-md h-full bg-[#0b1020] border-l border-[#1f2b4d] shadow-2xl flex flex-col text-white"
        role="dialog"
        aria-modal="true"
        aria-labelledby="candidate-drawer-name"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-5 border-b border-[#1b2542] flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2
              id="candidate-drawer-name"
              className="text-lg font-bold font-sora text-white truncate"
            >
              {applicant.full_name}
            </h2>
            <p className="text-xs text-slate-400 mt-1 truncate">
              {applicant.email}
              {applicant.phone ? ` \u00b7 ${applicant.phone}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close candidate profile"
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-[#151f38] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6 text-xs">
          {/* Advisory Suitability / Eligibility Banner */}
          <section className="space-y-2.5">
            {isAssigned && (
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold bg-emerald-950/60 text-emerald-300 border border-emerald-500/35">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Assignment confirmed &middot; Mandatory qualifications verified</span>
              </div>
            )}
            {isEligible && suitabilityPercent !== null ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <span>Suitability (Advisory)</span>
                  <span className="text-sm font-bold text-white normal-case">
                    {suitabilityPercent}%
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-[#151f38] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#4b5bd8] to-[#7c8cff] transition-all duration-300"
                    style={{ width: `${Math.min(100, Math.max(4, suitabilityPercent))}%` }}
                  />
                </div>
                <p className="text-[11px] text-slate-400">
                  Helps compare applicants. You make the final decision.
                </p>
              </div>
            ) : !isEligible ? (
              <div className="p-3.5 rounded-xl bg-rose-950/35 border border-rose-500/40 space-y-1.5">
                <div className="flex items-center gap-1.5 text-rose-300 font-semibold">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>Stage 1 Eligibility Unmet</span>
                </div>
                <ul className="space-y-1 pl-5 list-disc text-[11px] text-rose-200/90">
                  {(applicant.unmet_requirements || []).map((req, idx) => (
                    <li key={idx}>{req}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-[11px] text-slate-400">
                Meets all mandatory Stage 1 prerequisites.
              </p>
            )}
          </section>

          {/* Qualifications */}
          <section className="pt-4 border-t border-[#1b2542] space-y-3">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-indigo-400">
              Qualifications
            </h3>
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-4">
                <span className="text-slate-400 shrink-0">Verified experience</span>
                <span className="font-semibold text-white text-right">
                  {applicant.experience_months ?? 0} months
                </span>
              </div>
              <div className="flex items-start justify-between gap-4">
                <span className="text-slate-400 shrink-0">Certifications</span>
                <span className="font-semibold text-white text-right leading-relaxed">
                  {certsList.length > 0 ? certsList.join(', ') : 'None verified'}
                </span>
              </div>
              {requiredTopics.map((topic) => (
                <div key={topic.topic_id} className="flex items-start justify-between gap-4">
                  <span className="text-slate-400">{topic.topic_name}</span>
                  <span
                    className={`font-semibold text-right shrink-0 ${
                      topic.passed || topic.state === 'PASSED' || topic.state === 'ASSESSED_AND_PASSED'
                        ? 'text-white'
                        : topic.state === 'FAILED' || topic.state === 'ASSESSED_AND_FAILED'
                        ? 'text-rose-400'
                        : 'text-amber-300'
                    }`}
                  >
                    {topic.score !== null && topic.score !== undefined
                      ? `${Math.round(Number(topic.score))}%`
                      : formatTopicState(topic.state)}
                  </span>
                </div>
              ))}
              <div className="flex items-start justify-between gap-4">
                <span className="text-slate-400 shrink-0">Current workload</span>
                <span className="font-semibold text-slate-200 text-right">
                  {Number(applicant.active_assignments_count || 0) > 0
                    ? `${applicant.active_assignments_count} active task${
                        applicant.active_assignments_count === 1 ? '' : 's'
                      }`
                    : 'Available (0 active)'}
                </span>
              </div>
            </div>

            {/* Compact expandable Live Verification Check */}
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setShowLiveCheck((prev) => !prev)}
                className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[#0f172e] hover:bg-[#141f3d] border border-[#1f2b4d] text-[11px] font-medium text-slate-300 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <Video className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Live Verification Check: {applicant.live_check_status || 'NOT_REQUESTED'}</span>
                </span>
                {showLiveCheck ? (
                  <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                )}
              </button>

              {showLiveCheck && (
                <div className="mt-2 p-3 rounded-xl bg-[#080d1a] border border-[#1b2542] space-y-2.5 text-[11px]">
                  {applicant.live_check_status === 'SCHEDULED' ? (
                    <div className="space-y-2">
                      <p className="text-slate-300">
                        Scheduled: {applicant.live_check_scheduled_at || 'Pending time'}
                      </p>
                      {applicant.live_check_meeting_url && (
                        <a
                          href={applicant.live_check_meeting_url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-indigo-400 hover:underline block truncate"
                        >
                          {applicant.live_check_meeting_url}
                        </a>
                      )}
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={isActionLoading}
                          onClick={() =>
                            onCompleteLiveCheck(applicant.application_id, { outcome: 'PASSED' })
                          }
                          className="flex-1 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 border border-emerald-500/40 font-semibold cursor-pointer"
                        >
                          Mark Passed
                        </button>
                        <button
                          type="button"
                          disabled={isActionLoading}
                          onClick={() =>
                            onCompleteLiveCheck(applicant.application_id, { outcome: 'FAILED' })
                          }
                          className="flex-1 py-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600/35 text-rose-300 border border-rose-500/40 font-semibold cursor-pointer"
                        >
                          Mark Failed
                        </button>
                      </div>
                    </div>
                  ) : (
                    <form onSubmit={handleScheduleLiveSubmit} className="space-y-2">
                      <input
                        type="datetime-local"
                        value={liveCheckAt}
                        onChange={(e) => setLiveCheckAt(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[#0d1428] border border-[#24335c] text-white"
                        required
                      />
                      <input
                        type="url"
                        value={liveCheckUrl}
                        onChange={(e) => setLiveCheckUrl(e.target.value)}
                        placeholder="https://meet.google.com/..."
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[#0d1428] border border-[#24335c] text-white placeholder:text-slate-500"
                        required
                      />
                      <input
                        type="text"
                        value={liveCheckNotes}
                        onChange={(e) => setLiveCheckNotes(e.target.value)}
                        placeholder="Optional agenda notes"
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[#0d1428] border border-[#24335c] text-white placeholder:text-slate-500"
                      />
                      <button
                        type="submit"
                        disabled={isActionLoading}
                        className="w-full py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold cursor-pointer"
                      >
                        Schedule Live Check
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* Past Tasks & Ratings */}
          <section className="pt-4 border-t border-[#1b2542] space-y-3">
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-indigo-400">
              <span>Past Tasks</span>
              {avgRatingStr && (
                <>
                  <span className="text-slate-500">&middot;</span>
                  <span className="inline-flex items-center gap-1 text-amber-400">
                    <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                    <span>{avgRatingStr} AVG</span>
                  </span>
                </>
              )}
            </div>

            {pastTasks.length === 0 ? (
              <p className="text-xs text-slate-400 py-2">
                No completed VerifyMesh tasks yet.
              </p>
            ) : (
              <div className="space-y-4">
                {pastTasks.map((pt) => {
                  const ptRating = formatRating(pt.performance_rating);
                  const completedMonth = formatMonthYear(pt.completed_at);
                  return (
                    <div key={pt.assignment_id} className="space-y-1">
                      <div className="flex items-start justify-between gap-3">
                        <p className="font-semibold text-white text-xs leading-snug">
                          {pt.task_name}
                        </p>
                        {ptRating && (
                          <span className="inline-flex items-center gap-1 font-bold text-white shrink-0">
                            <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                            <span>{ptRating}</span>
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400 leading-relaxed">
                        {completedMonth}
                        {completedMonth && pt.completion_notes ? ' \u00b7 ' : ''}
                        {pt.completion_notes ? `\u201c${pt.completion_notes}\u201d` : ''}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Sticky Footer */}
        <div className="px-6 py-4 border-t border-[#1b2542] bg-[#080d1a] shrink-0 space-y-3">
          {activeFooterMode === 'complete' && isAssigned && (
            <form onSubmit={handleConfirmComplete} className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">Rate delivery performance</span>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((starVal) => (
                    <button
                      key={starVal}
                      type="button"
                      onClick={() => setCompletionRating(starVal)}
                      aria-label={`Rate ${starVal} stars`}
                      className="p-0.5 cursor-pointer"
                    >
                      <Star
                        className={`w-4 h-4 ${
                          starVal <= completionRating
                            ? 'fill-amber-400 text-amber-400'
                            : 'text-slate-600'
                        }`}
                      />
                    </button>
                  ))}
                  <span className="ml-1 text-xs font-bold text-amber-300">
                    {completionRating.toFixed(1)}
                  </span>
                </div>
              </div>
              <textarea
                rows={2}
                value={completionNotes}
                onChange={(e) => setCompletionNotes(e.target.value)}
                placeholder="Brief review feedback for the agent's track record..."
                className="w-full px-3 py-2 rounded-xl bg-[#0d1428] border border-[#24335c] text-xs text-white placeholder:text-slate-500"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setActiveFooterMode(null)}
                  className="px-3 py-1.5 rounded-xl text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isActionLoading}
                  className="px-4 py-1.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer disabled:opacity-50"
                >
                  Save &amp; Complete
                </button>
              </div>
            </form>
          )}

          {activeFooterMode === 'cancel' && isAssigned && (
            <form onSubmit={handleConfirmCancel} className="space-y-2.5">
              <input
                type="text"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Reason for cancelling assignment (optional)"
                className="w-full px-3 py-2 rounded-xl bg-[#0d1428] border border-[#24335c] text-xs text-white placeholder:text-slate-500"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setActiveFooterMode(null)}
                  className="px-3 py-1.5 rounded-xl text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={isActionLoading}
                  className="px-4 py-1.5 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer disabled:opacity-50"
                >
                  Confirm Cancellation
                </button>
              </div>
            </form>
          )}

          {activeFooterMode === 'reject' && !isTerminal && (
            <form onSubmit={handleConfirmReject} className="space-y-2.5">
              <input
                type="text"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Optional note for applicant rejection"
                className="w-full px-3 py-2 rounded-xl bg-[#0d1428] border border-[#24335c] text-xs text-white placeholder:text-slate-500"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setActiveFooterMode(null)}
                  className="px-3 py-1.5 rounded-xl text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={isActionLoading}
                  className="px-4 py-1.5 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer disabled:opacity-50"
                >
                  Confirm Rejection
                </button>
              </div>
            </form>
          )}

          {!activeFooterMode && (
            <div className="flex items-center justify-between gap-3">
              {!isTerminal ? (
                <>
                  <div className="flex items-center gap-2">
                    {applicant.status === 'Shortlisted' ? (
                      <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-indigo-950/60 text-indigo-300 border border-indigo-500/35">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Shortlisted</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={isActionLoading}
                        onClick={() => onShortlist(applicant.application_id)}
                        className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#111933] hover:bg-[#19254a] text-slate-200 border border-[#2b3a67] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        Shortlist
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isActionLoading}
                      onClick={() => setActiveFooterMode('reject')}
                      className="px-2.5 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-rose-300 hover:bg-rose-950/30 transition-colors cursor-pointer"
                    >
                      Reject
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={!canSelect || isActionLoading}
                    onClick={() => onSelectCandidate(applicant)}
                    title={
                      !isEligible
                        ? 'Applicant does not meet all Stage 1 requirements'
                        : remainingPositions <= 0
                        ? 'All task positions are filled'
                        : 'Assign candidate to this task'
                    }
                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-[#5a69f0] to-[#6e7cf8] hover:from-[#6775f5] hover:to-[#7b89ff] text-white shadow-lg shadow-indigo-500/20 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Select candidate
                  </button>
                </>
              ) : isAssigned ? (
                <>
                  <button
                    type="button"
                    disabled={isActionLoading}
                    onClick={() => setActiveFooterMode('cancel')}
                    className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#111933] hover:bg-rose-950/40 text-rose-300 border border-[#2b3a67] hover:border-rose-500/40 transition-colors cursor-pointer"
                  >
                    Cancel assignment
                  </button>
                  <button
                    type="button"
                    disabled={isActionLoading}
                    onClick={() => setActiveFooterMode('complete')}
                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors cursor-pointer"
                  >
                    Complete &amp; Rate
                  </button>
                </>
              ) : (
                <div className="flex items-center justify-between w-full text-xs text-slate-400">
                  <span>Status: {applicant.assignment_status || applicant.status}</span>
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#111933] hover:bg-[#19254a] text-white border border-[#2b3a67] cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
