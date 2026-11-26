import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BrainCircuit,
  Calendar,
  CheckCircle2,
  Mail,
  Phone,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';

const AssignmentConfirmationBody = ({
  applicant,
  task,
  officer,
  onClose,
  onConfirm,
  isSubmitting,
  serverError,
  serverUnmetRequirements,
}) => {
  const [startDate, setStartDate] = useState(() =>
    task?.start_date ? String(task.start_date).split('T')[0] : ''
  );
  const [endDate, setEndDate] = useState('');
  const [instructions, setInstructions] = useState('');
  const [contactName, setContactName] = useState(() =>
    (officer?.full_name || officer?.fullName || 'Workforce Officer')
      .replace(/\s*\(Verified\)/gi, '')
      .trim()
  );
  const [contactEmail, setContactEmail] = useState(() => officer?.email || '');
  const [contactPhone, setContactPhone] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [localError, setLocalError] = useState(null);

  const appliedThreshold = applicant.applied_threshold ?? applicant.advisory_threshold ?? 0.6;
  const hasSuitabilityScore =
    applicant.suitability_score !== null && applicant.suitability_score !== undefined;
  const isBelowAdvisoryThreshold =
    hasSuitabilityScore && Number(applicant.suitability_score) < Number(appliedThreshold);
  const isEligible = Boolean(applicant.meets_prerequisites);
  const requiredTopics = (applicant.topic_evaluations || []).filter(
    (t) => t.state && t.state !== 'NOT_REQUIRED'
  );
  const todayFormatted = new Date().toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    setLocalError(null);

    if (!isEligible) {
      setLocalError('Applicant does not satisfy all mandatory Stage 1 requirements.');
      return;
    }

    if (startDate && endDate && endDate < startDate) {
      setLocalError('Assignment end date cannot be earlier than the start date.');
      return;
    }

    if (isBelowAdvisoryThreshold && !overrideReason.trim()) {
      setLocalError(
        'Please provide an administrative justification when assigning below the Stage 2 advisory threshold.'
      );
      return;
    }

    onConfirm({
      start_date: startDate || null,
      end_date: endDate || null,
      assignment_instructions: instructions.trim() || null,
      contact_name: contactName.trim() || null,
      contact_email: contactEmail.trim() || null,
      contact_phone: contactPhone.trim() || null,
      ...(overrideReason.trim() ? { override_reason: overrideReason.trim() } : {}),
    });
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
      <div className="p-5 overflow-y-auto space-y-4 text-xs">
        {/* Summary Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1b2542] space-y-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              Selected Agent
            </span>
            <p className="text-sm font-bold text-white font-sora">{applicant.full_name}</p>
            <div className="space-y-0.5 text-[11px] text-slate-400">
              <p className="flex items-center gap-1.5 truncate">
                <Mail className="w-3 h-3 text-slate-500 shrink-0" />
                <span className="truncate">{applicant.email}</span>
              </p>
              {applicant.phone && (
                <p className="flex items-center gap-1.5">
                  <Phone className="w-3 h-3 text-slate-500 shrink-0" />
                  <span>{applicant.phone}</span>
                </p>
              )}
            </div>
            <p className="text-[11px] text-slate-400 pt-1 border-t border-[#1b2542]">
              Current Application Status:{' '}
              <span className="font-semibold text-indigo-300">{applicant.status}</span>
            </p>
            <p className="text-[11px] text-slate-400">
              Track Record:{' '}
              <span className="font-semibold text-slate-200">
                {Number(applicant.past_tasks_count || 0) > 0
                  ? `${applicant.past_tasks_count} past task${applicant.past_tasks_count === 1 ? '' : 's'}${
                      applicant.average_rating != null
                        ? ` \u00b7 \u2605 ${Number(applicant.average_rating).toFixed(1)}`
                        : ''
                    }`
                  : 'No completed tasks yet'}
              </span>
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1b2542] space-y-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              Task &amp; Assignment Metadata
            </span>
            <p className="text-sm font-bold text-white font-sora line-clamp-2">
              {task?.task_name}
            </p>
            <div className="space-y-0.5 text-[11px] text-slate-300">
              {task?.employer_name && (
                <p>
                  Organization: <span className="font-semibold text-white">{task.employer_name}</span>
                </p>
              )}
              <p>
                Assignment Date: <span className="font-semibold text-white">{todayFormatted}</span>
              </p>
              <p>
                Compensation:{' '}
                <span className="font-semibold text-emerald-300">
                  {task?.payout || task?.payment_type || 'Per task specification'}
                </span>
              </p>
              {task?.expected_duration && (
                <p>
                  Duration: <span className="font-semibold text-white">{task.expected_duration}</span>
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Stage 1 Mandatory Eligibility Verification */}
        <div
          className={`p-4 rounded-xl border space-y-2.5 ${
            isEligible
              ? 'bg-emerald-950/25 border-emerald-500/35'
              : 'bg-rose-950/30 border-rose-500/40'
          }`}
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              {isEligible ? (
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              )}
              <span className="text-xs font-bold text-white">
                Stage 1 Deterministic Eligibility Verification
              </span>
            </div>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                isEligible
                  ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40'
                  : 'bg-rose-950/70 text-rose-300 border-rose-500/40'
              }`}
            >
              {isEligible ? 'All Mandatory Gates Satisfied' : 'Ineligible — Blocked'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
            <div className="p-2.5 rounded-lg bg-[#080d1a] border border-[#1b2542] flex items-center justify-between gap-2">
              <span className="text-slate-400">Experience</span>
              <span className="font-semibold text-emerald-300 flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" />
                {applicant.experience_months} mos verified
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-[#080d1a] border border-[#1b2542] flex items-center justify-between gap-2">
              <span className="text-slate-400">Certifications</span>
              <span className="font-semibold text-emerald-300 flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" />
                {applicant.certifications?.length
                  ? `${applicant.certifications.length} verified`
                  : 'Satisfied'}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-[#080d1a] border border-[#1b2542] flex items-center justify-between gap-2">
              <span className="text-slate-400">Assessments</span>
              <span className="font-semibold text-emerald-300 flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" />
                {requiredTopics.length > 0
                  ? `${requiredTopics.filter((t) => t.passed).length}/${requiredTopics.length} passed`
                  : applicant.latest_score != null
                    ? `${applicant.latest_score}% passed`
                    : 'Satisfied'}
              </span>
            </div>
          </div>

          {requiredTopics.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {requiredTopics.map((top) => (
                <span
                  key={top.topic_id}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                    top.passed
                      ? 'bg-emerald-950/60 text-emerald-300 border-emerald-500/35'
                      : 'bg-rose-950/60 text-rose-300 border-rose-500/35'
                  }`}
                >
                  {top.topic_name}: {top.score != null ? `${top.score}%` : 'Pending'} (Min {top.passing_score}%)
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Advisory Stage 2 ML Note & Optional Below-Threshold Justification */}
        {hasSuitabilityScore && (
          <div
            className={`p-3.5 rounded-xl border space-y-2 ${
              isBelowAdvisoryThreshold
                ? 'bg-amber-950/25 border-amber-500/40'
                : 'bg-[#0d1428] border-indigo-500/30'
            }`}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-300">
                <BrainCircuit className="w-3.5 h-3.5 text-indigo-400" />
                Stage 2 Advisory Suitability:{' '}
                <span className="text-white">
                  {applicant.advisory_tier || applicant.suitability_label} ({applicant.suitability_percent}%)
                </span>
              </span>
              <span className="text-[10px] text-slate-400">
                Advisory only &bull; Officer retains final authority
              </span>
            </div>

            {isBelowAdvisoryThreshold && (
              <div className="space-y-1.5 pt-1 border-t border-amber-500/25">
                <p className="text-[11px] text-amber-200 flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    Suitability score ({applicant.suitability_percent}%) is below the advisory threshold (&tau; ={' '}
                    {appliedThreshold}). Provide a governance justification for the audit log to proceed.
                  </span>
                </p>
                <textarea
                  rows={2}
                  required
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder="Enter officer justification for assigning below advisory threshold..."
                  className="w-full p-2.5 rounded-lg bg-[#070b14] border border-amber-500/40 focus:border-amber-400 focus:outline-none text-xs text-white placeholder:text-slate-500"
                />
              </div>
            )}
          </div>
        )}

        {/* Assignment Schedule, Instructions & Contact Info */}
        <div className="p-4 rounded-xl bg-[#0d1428] border border-[#1b2542] space-y-3">
          <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-indigo-400" />
            Assignment Schedule, Instructions &amp; Contact Person
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Start Date (Optional)
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg bg-[#080d1a] border border-[#23315c] focus:border-indigo-500 focus:outline-none text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Expected End Date (Optional)
              </label>
              <input
                type="date"
                value={endDate}
                min={startDate || undefined}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg bg-[#080d1a] border border-[#23315c] focus:border-indigo-500 focus:outline-none text-xs text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-300 mb-1">
              Assignment Instructions for Agent (Optional)
            </label>
            <textarea
              rows={3}
              maxLength={1500}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Provide onboarding steps, reporting cadence, or coordination instructions for the assigned agent..."
              className="w-full px-3 py-2 rounded-lg bg-[#080d1a] border border-[#23315c] focus:border-indigo-500 focus:outline-none text-xs text-white placeholder:text-slate-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 border-t border-[#1b2542]">
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Contact Name
              </label>
              <input
                type="text"
                maxLength={150}
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Workforce Officer name"
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#080d1a] border border-[#23315c] focus:border-indigo-500 focus:outline-none text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Contact Email
              </label>
              <input
                type="email"
                maxLength={150}
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="officer@verifymesh.io"
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#080d1a] border border-[#23315c] focus:border-indigo-500 focus:outline-none text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Contact Phone (Optional)
              </label>
              <input
                type="text"
                maxLength={50}
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="+254..."
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#080d1a] border border-[#23315c] focus:border-indigo-500 focus:outline-none text-xs text-white"
              />
            </div>
          </div>
        </div>

        {/* Error Banner */}
        {(localError || serverError) && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-rose-950/50 border border-rose-500/40 text-xs text-rose-200 space-y-1.5"
          >
            <div className="flex items-start gap-2 font-semibold text-rose-300">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{localError || serverError}</span>
            </div>
            {Array.isArray(serverUnmetRequirements) && serverUnmetRequirements.length > 0 && (
              <ul className="list-disc pl-6 space-y-0.5 text-[11px] text-rose-200/90">
                {serverUnmetRequirements.map((req, idx) => (
                  <li key={idx}>{req}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="p-4 border-t border-[#1b2542] bg-[#080d1a] flex items-center justify-end gap-3 shrink-0">
        <button
          type="button"
          disabled={isSubmitting}
          onClick={onClose}
          className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#12192e] text-slate-300 hover:text-white border border-[#2b3a67] transition-all cursor-pointer disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={
            isSubmitting ||
            !isEligible ||
            (isBelowAdvisoryThreshold && !overrideReason.trim())
          }
          className="px-4 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white shadow-md flex items-center gap-1.5 cursor-pointer transition-all disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <CheckCircle2 className="w-4 h-4" />
          <span>{isSubmitting ? 'Confirming Assignment...' : 'Confirm Formal Assignment'}</span>
        </button>
      </div>
    </form>
  );
};

export const AssignmentConfirmationModal = ({
  isOpen,
  onClose,
  applicant,
  task,
  officer,
  onConfirm,
  isSubmitting = false,
  serverError = null,
  serverUnmetRequirements = [],
}) => {
  const dialogRef = useRef(null);
  const pressedOutsideRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && applicant) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen, applicant]);

  const isPointerOutside = (e, dialog) => {
    const rect = dialog.getBoundingClientRect();
    return (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    );
  };

  if (!applicant) {
    return (
      <dialog
        ref={dialogRef}
        closedby="any"
        aria-label="Assignment Confirmation"
        onClose={onClose}
        className="hidden"
      />
    );
  }

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      aria-labelledby="assign-confirm-title"
      onCancel={(e) => {
        if (isSubmitting) {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      onPointerDown={(e) => {
        if (dialogRef.current && !('closedBy' in HTMLDialogElement.prototype)) {
          pressedOutsideRef.current = isPointerOutside(e, dialogRef.current);
        }
      }}
      onPointerUp={(e) => {
        if (
          !isSubmitting &&
          dialogRef.current &&
          !('closedBy' in HTMLDialogElement.prototype) &&
          pressedOutsideRef.current &&
          isPointerOutside(e, dialogRef.current)
        ) {
          pressedOutsideRef.current = false;
          onClose();
        }
      }}
      className="m-auto w-[calc(100%-1.5rem)] max-w-2xl bg-[#0b1020] rounded-2xl shadow-2xl border border-[#2b3a67] p-0 text-[#e8ebf7] max-h-[92vh] overflow-hidden backdrop:bg-black/80 backdrop:backdrop-blur-sm open:flex open:flex-col"
    >
      {/* Header */}
      <div className="p-5 border-b border-[#1b2542] bg-[#080d1a] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-emerald-950/70 border border-emerald-500/40 text-emerald-400 flex items-center justify-center shrink-0">
            <UserCheck className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2
              id="assign-confirm-title"
              className="text-base font-bold font-sora text-white truncate"
            >
              Confirm Formal Task Assignment
            </h2>
            <p className="text-xs text-slate-400 truncate">
              Review verified Stage 1 eligibility and configure assignment instructions before confirming.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={isSubmitting}
          onClick={onClose}
          aria-label="Close modal"
          className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-[#151f38] transition-colors cursor-pointer shrink-0 disabled:opacity-50"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {isOpen && (
        <AssignmentConfirmationBody
          key={`${applicant.application_id}-${task?.task_id || ''}`}
          applicant={applicant}
          task={task}
          officer={officer}
          onClose={onClose}
          onConfirm={onConfirm}
          isSubmitting={isSubmitting}
          serverError={serverError}
          serverUnmetRequirements={serverUnmetRequirements}
        />
      )}
    </dialog>
  );
};
