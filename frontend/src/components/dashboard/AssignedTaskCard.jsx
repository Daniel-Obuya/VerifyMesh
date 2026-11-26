import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, XCircle } from 'lucide-react';
import { formatDateDisplay } from '../../utils/taskStatusUtils';

const formatCompensationValue = (assignment) => {
  if (!assignment) return 'Not specified';
  const curr = (assignment.currency || 'KES').toUpperCase();
  const payType = assignment.payment_type || 'Fixed Budget';

  if (payType === 'Hourly' && assignment.hourly_rate_min != null) {
    const min = Number(assignment.hourly_rate_min);
    const max = assignment.hourly_rate_max != null ? Number(assignment.hourly_rate_max) : null;
    if (max && max > min) {
      return `${curr} ${min.toLocaleString()} - ${max.toLocaleString()} / hr`;
    }
    return `${curr} ${min.toLocaleString()} / hr`;
  }

  if (payType === 'Fixed Budget' && assignment.fixed_budget != null) {
    return `${curr} ${Number(assignment.fixed_budget).toLocaleString()}`;
  }

  if (assignment.compensation_amount != null) {
    return `${curr} ${Number(assignment.compensation_amount).toLocaleString()}`;
  }

  if (assignment.payout) {
    return String(assignment.payout).replace(/\s*\(Fixed Budget\)\s*$/i, '').trim() || 'Not specified';
  }

  return 'Not specified';
};

export const AssignedTaskCard = ({ assignment }) => {
  const status = assignment?.assignment_status || 'ASSIGNED';
  const isCompleted = status === 'COMPLETED';
  const isCancelled = status === 'CANCELLED';

  const statusLabel = isCompleted
    ? 'Completed'
    : isCancelled
      ? 'Cancelled'
      : 'Assigned';

  const statusBadgeClass = isCompleted
    ? 'bg-indigo-950/70 text-indigo-300 border-indigo-500/40'
    : isCancelled
      ? 'bg-slate-900/70 text-slate-400 border-slate-700/60'
      : 'bg-emerald-950/70 text-emerald-400 border-emerald-500/40';

  const assignedDateText = formatDateDisplay(assignment?.assigned_at) || 'Not specified';
  const startDateText = formatDateDisplay(assignment?.start_date) || 'Not specified';
  const compensationText = formatCompensationValue(assignment);
  const subtitleParts = [assignment?.category_name || assignment?.category, assignment?.employer_name]
    .filter(Boolean);

  return (
    <article
      className={`bg-[#0b1020]/95 rounded-2xl border p-5 sm:p-6 shadow-[0_0_25px_rgba(15,23,42,0.75)] flex flex-col justify-between transition-all ${
        isCompleted
          ? 'border-indigo-500/45 bg-gradient-to-br from-[#0b1020] to-indigo-950/20'
          : isCancelled
            ? 'border-slate-800 bg-[#0b1020]/80'
            : 'border-emerald-500/45 bg-gradient-to-br from-[#0b1020] to-emerald-950/15 hover:border-emerald-400/60'
      }`}
    >
      <div className="space-y-4">
        {/* Card Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Link
              to={`/assignments/${assignment.assignment_id}`}
              className="text-base font-bold font-sora text-white hover:text-emerald-300 leading-snug line-clamp-2 transition-colors block"
            >
              {assignment.title || assignment.task_name}
            </Link>
            {subtitleParts.length > 0 && (
              <p className="text-xs text-indigo-300/90 font-medium mt-1 truncate">
                {subtitleParts.join(' · ')}
              </p>
            )}
          </div>

          <div className="shrink-0 flex flex-col items-end gap-1">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${statusBadgeClass}`}
            >
              {isCancelled ? (
                <XCircle className="w-3 h-3 text-slate-400" aria-hidden="true" />
              ) : (
                <CheckCircle2
                  className={`w-3 h-3 ${isCompleted ? 'text-indigo-400' : 'text-emerald-400'}`}
                  aria-hidden="true"
                />
              )}
              <span>{statusLabel}</span>
            </span>
            {!isCancelled && (
              <span className="text-[10px] font-medium text-emerald-300/80">
                {isCompleted ? 'Assignment completed.' : 'Assignment confirmed.'}
              </span>
            )}
          </div>
        </div>

        {/* Structured Assignment Details */}
        <div className="rounded-xl bg-[#0d1428] border border-[#1e2a4a] overflow-hidden text-xs">
          <dl className="divide-y divide-[#1b2542]">
            <div className="px-3.5 py-2 flex items-center justify-between gap-3">
              <dt className="text-slate-400 font-medium">Compensation</dt>
              <dd className="font-bold text-white text-right">{compensationText}</dd>
            </div>
            <div className="px-3.5 py-2 flex items-center justify-between gap-3">
              <dt className="text-slate-400 font-medium">Compensation type</dt>
              <dd className="font-semibold text-slate-200 text-right">
                {assignment.payment_type || 'Not specified'}
              </dd>
            </div>
            <div className="px-3.5 py-2 flex items-center justify-between gap-3">
              <dt className="text-slate-400 font-medium">Duration</dt>
              <dd className="font-semibold text-slate-200 text-right">
                {assignment.expected_duration || 'Not specified'}
              </dd>
            </div>
            <div className="px-3.5 py-2 flex items-center justify-between gap-3">
              <dt className="text-slate-400 font-medium">Assignment date</dt>
              <dd className="font-semibold text-slate-200 text-right">{assignedDateText}</dd>
            </div>
            <div className="px-3.5 py-2 flex items-center justify-between gap-3">
              <dt className="text-slate-400 font-medium">Start date</dt>
              <dd className="font-semibold text-slate-200 text-right">{startDateText}</dd>
            </div>
          </dl>
        </div>

        {/* Assignment Guidance Note */}
        <p className="text-xs text-slate-300 leading-relaxed">
          {isCompleted
            ? `This assignment has been marked as completed${
                assignment.completed_at ? ` on ${formatDateDisplay(assignment.completed_at)}` : ''
              }.`
            : isCancelled
              ? 'This assignment was cancelled.'
              : 'You have been selected for this task. Review the responsibilities, expected deliverables and assignment instructions before proceeding.'}
        </p>
      </div>

      {/* Action Footer */}
      <div className="pt-4 mt-4 border-t border-[#1b2542] flex items-center justify-between gap-3">
        <span className="text-[11px] font-mono text-slate-400">
          {assignment.assignment_reference || `Ref #${assignment.assignment_id}`}
        </span>
        <Link
          to={`/assignments/${assignment.assignment_id}`}
          className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#2942d9] to-[#5a6ef0] hover:brightness-110 text-white font-semibold text-xs shadow-[0_0_15px_rgba(70,93,235,0.35)] inline-flex items-center gap-1.5 transition-all"
        >
          <span>View Assignment Details</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
};
