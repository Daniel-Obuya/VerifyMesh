import React, { useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  Search,
  Star,
  X,
} from 'lucide-react';

const ITEMS_PER_PAGE = 8;

const formatShortDate = (isoString) => {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
};

const STATUS_STYLE = {
  ASSIGNED: {
    label: 'Active',
    badge: 'bg-emerald-950/70 text-emerald-400 border-emerald-500/35',
  },
  COMPLETED: {
    label: 'Completed',
    badge: 'bg-indigo-950/70 text-indigo-300 border-indigo-500/35',
  },
  CANCELLED: {
    label: 'Cancelled',
    badge: 'bg-rose-950/60 text-rose-300 border-rose-500/35',
  },
};

export const AssignmentsTablePanel = ({
  assignments = [],
  onCompleteAssignment,
  onCancelAssignment,
  onOpenTaskApplicants,
}) => {
  const [statusTab, setStatusTab] = useState('all'); // 'all' | 'ASSIGNED' | 'COMPLETED' | 'CANCELLED'
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);

  const [completeModalTarget, setCompleteModalTarget] = useState(null);
  const [ratingValue, setRatingValue] = useState(5);
  const [completionNotes, setCompletionNotes] = useState('');
  const [isSubmittingComplete, setIsSubmittingComplete] = useState(false);

  const [cancelModalTarget, setCancelModalTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState('');
  const [isSubmittingCancel, setIsSubmittingCancel] = useState(false);

  useEffect(() => {
    if (!completeModalTarget && !cancelModalTarget) return undefined;
    const handleKey = (event) => {
      if (event.key === 'Escape') {
        if (!isSubmittingComplete) setCompleteModalTarget(null);
        if (!isSubmittingCancel) setCancelModalTarget(null);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [completeModalTarget, cancelModalTarget, isSubmittingComplete, isSubmittingCancel]);

  const counts = useMemo(() => {
    const activeCount = assignments.filter((a) => a.assignment_status === 'ASSIGNED').length;
    const completedCount = assignments.filter((a) => a.assignment_status === 'COMPLETED').length;
    const cancelledCount = assignments.filter((a) => a.assignment_status === 'CANCELLED').length;
    return {
      allCount: assignments.length,
      activeCount,
      completedCount,
      cancelledCount,
    };
  }, [assignments]);

  const filteredAssignments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assignments.filter((row) => {
      if (statusTab !== 'all' && row.assignment_status !== statusTab) {
        return false;
      }
      if (q) {
        const agentMatch = (row.agent_name || '').toLowerCase().includes(q);
        const emailMatch = (row.agent_email || '').toLowerCase().includes(q);
        const taskMatch = (row.task_name || '').toLowerCase().includes(q);
        const refMatch = (row.assignment_reference || '').toLowerCase().includes(q);
        if (!agentMatch && !emailMatch && !taskMatch && !refMatch) return false;
      }
      return true;
    });
  }, [assignments, statusTab, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredAssignments.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const pageStart = (safePage - 1) * ITEMS_PER_PAGE;
  const paginatedRows = filteredAssignments.slice(pageStart, pageStart + ITEMS_PER_PAGE);

  const handleOpenComplete = (row) => {
    setRatingValue(5);
    setCompletionNotes('');
    setCompleteModalTarget(row);
  };

  const handleSubmitComplete = async (event) => {
    event.preventDefault();
    if (!completeModalTarget) return;
    setIsSubmittingComplete(true);
    try {
      await onCompleteAssignment(
        completeModalTarget.assignment_id,
        completionNotes,
        ratingValue
      );
      setCompleteModalTarget(null);
    } finally {
      setIsSubmittingComplete(false);
    }
  };

  const handleOpenCancel = (row) => {
    setCancelReason('');
    setCancelModalTarget(row);
  };

  const handleSubmitCancel = async (event) => {
    event.preventDefault();
    if (!cancelModalTarget) return;
    setIsSubmittingCancel(true);
    try {
      await onCancelAssignment(cancelModalTarget.assignment_id, cancelReason);
      setCancelModalTarget(null);
    } finally {
      setIsSubmittingCancel(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header Banner */}
      <div className="bg-[#0b1020] rounded-2xl p-6 sm:p-7 border border-[#1b2542] shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-bold text-indigo-400 tracking-wider uppercase block">
            WORKFORCE OPERATIONS
          </span>
          <h1 className="text-2xl sm:text-3xl font-bold font-sora text-white mt-1 tracking-tight">
            Assignments
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Monitor active agents on the ground, record completion ratings, or cancel assignments from one view.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto text-xs">
          <span className="px-3 py-1.5 rounded-xl bg-emerald-950/60 text-emerald-300 border border-emerald-500/35 font-semibold">
            {counts.activeCount} Active
          </span>
          <span className="px-3 py-1.5 rounded-xl bg-indigo-950/60 text-indigo-300 border border-indigo-500/35 font-semibold">
            {counts.completedCount} Completed
          </span>
        </div>
      </div>

      {/* Main Unified Table Card */}
      <div className="rounded-2xl bg-[#0b1020] border border-[#1b2542] overflow-hidden shadow-xl">
        {/* Tabs */}
        <div className="px-5 pt-2 border-b border-[#1b2542] flex items-center gap-6 overflow-x-auto">
          {[
            { id: 'all', label: 'All assignments', count: counts.allCount },
            { id: 'ASSIGNED', label: 'Active', count: counts.activeCount },
            { id: 'COMPLETED', label: 'Completed', count: counts.completedCount },
            { id: 'CANCELLED', label: 'Cancelled', count: counts.cancelledCount },
          ].map((tab) => {
            const isActive = statusTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setStatusTab(tab.id);
                  setCurrentPage(1);
                }}
                className={`py-3.5 border-b-2 text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap transition-colors cursor-pointer ${
                  isActive
                    ? 'border-[#5a69f0] text-white'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                    isActive
                      ? 'bg-[#1a2547] text-indigo-300'
                      : 'bg-[#121a33] text-slate-400'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search Bar */}
        <div className="px-5 py-4 border-b border-[#141d38]">
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Search by agent, task, or reference..."
              className="w-full pl-10 pr-4 py-2 rounded-xl bg-[#080d1a] border border-[#1f2b4d] focus:border-[#5a69f0] focus:outline-none text-xs sm:text-sm text-white placeholder:text-slate-500"
            />
          </div>
        </div>

        {/* Table */}
        {paginatedRows.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <Briefcase className="w-8 h-8 text-slate-600 mx-auto mb-2.5" />
            <p className="text-sm font-semibold text-white">No assignments found</p>
            <p className="text-xs text-slate-400 mt-1">
              {assignments.length === 0
                ? 'Assigned tasks will appear here once candidates are selected from Review Applicants.'
                : 'No assignments match the active filter or search query.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#1b2542] text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <th className="py-3.5 px-5">Agent</th>
                  <th className="py-3.5 px-4">Task</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4">Outcome &amp; Rating</th>
                  <th className="py-3.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#141d38] text-xs sm:text-sm">
                {paginatedRows.map((row) => {
                  const statusMeta = STATUS_STYLE[row.assignment_status] || {
                    label: row.assignment_status,
                    badge: 'bg-slate-800 text-slate-300 border-slate-600',
                  };
                  const isActiveRow = row.assignment_status === 'ASSIGNED';
                  const isCompletedRow = row.assignment_status === 'COMPLETED';
                  const dateToShow = isCompletedRow
                    ? `Completed ${formatShortDate(row.completed_at)}`
                    : row.assignment_status === 'CANCELLED'
                    ? `Cancelled ${formatShortDate(row.cancelled_at)}`
                    : `Assigned ${formatShortDate(row.assigned_at)}`;

                  return (
                    <tr
                      key={row.assignment_id}
                      className="hover:bg-[#0f172e]/70 transition-colors"
                    >
                      <td className="py-4 px-5">
                        <p className="font-semibold text-white">{row.agent_name}</p>
                        <p className="text-[11px] text-slate-400 mt-0.5">{row.agent_email}</p>
                      </td>

                      <td className="py-4 px-4">
                        <button
                          type="button"
                          onClick={() => onOpenTaskApplicants(row.task_id)}
                          className="font-semibold text-white hover:text-indigo-300 transition-colors text-left cursor-pointer"
                        >
                          {row.task_name}
                        </button>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          {row.category_name || 'Operations'}
                          {row.payout ? ` \u00b7 ${row.payout}` : ''}
                          {' \u00b7 '}
                          <span className="font-mono text-slate-500">
                            {row.assignment_reference}
                          </span>
                        </p>
                      </td>

                      <td className="py-4 px-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${statusMeta.badge}`}
                        >
                          {statusMeta.label}
                        </span>
                        <p className="text-[11px] text-slate-400 mt-1">{dateToShow}</p>
                      </td>

                      <td className="py-4 px-4 max-w-xs">
                        {isCompletedRow ? (
                          <div className="space-y-1">
                            {row.performance_rating != null ? (
                              <span className="inline-flex items-center gap-1 font-bold text-white text-xs">
                                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                                <span>{Number(row.performance_rating).toFixed(1)}</span>
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-500">Unrated</span>
                            )}
                            {row.completion_notes && (
                              <p className="text-[11px] text-slate-400 line-clamp-1">
                                &ldquo;{row.completion_notes}&rdquo;
                              </p>
                            )}
                          </div>
                        ) : row.assignment_status === 'CANCELLED' ? (
                          <p className="text-[11px] text-slate-400 line-clamp-2">
                            {row.cancellation_reason || 'Cancelled by Workforce Officer'}
                          </p>
                        ) : (
                          <p className="text-[11px] text-slate-300">
                            {row.start_date
                              ? `Starts ${formatShortDate(row.start_date)}`
                              : 'In progress'}
                            {row.assigned_by_name ? ` \u00b7 By ${row.assigned_by_name}` : ''}
                          </p>
                        )}
                      </td>

                      <td className="py-4 px-5">
                        <div className="flex items-center justify-end gap-2">
                          {isActiveRow ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleOpenComplete(row)}
                                className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 border border-emerald-500/35 transition-colors cursor-pointer"
                              >
                                Complete &amp; Rate
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenCancel(row)}
                                className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#10182f] hover:bg-rose-950/40 text-rose-300 border border-[#24335c] hover:border-rose-500/40 transition-colors cursor-pointer"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onOpenTaskApplicants(row.task_id)}
                              className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-[#10182f] hover:bg-[#192447] text-slate-200 border border-[#24335c] transition-colors cursor-pointer"
                            >
                              View Task
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {filteredAssignments.length > 0 && (
          <div className="px-5 py-3.5 border-t border-[#1b2542] flex items-center justify-between gap-4 text-xs text-slate-400">
            <span>
              Showing {pageStart + 1}&ndash;
              {Math.min(pageStart + ITEMS_PER_PAGE, filteredAssignments.length)} of{' '}
              {filteredAssignments.length}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                className="px-3 py-1.5 rounded-xl bg-[#0d1428] hover:bg-[#162040] border border-[#1f2b4d] text-slate-300 font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Previous
              </button>
              <span className="px-2 text-slate-300">
                Page {safePage} of {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                className="px-3 py-1.5 rounded-xl bg-[#0d1428] hover:bg-[#162040] border border-[#1f2b4d] text-slate-300 font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Complete & Rate Modal */}
      {completeModalTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs"
          onClick={() => !isSubmittingComplete && setCompleteModalTarget(null)}
        >
          <form
            onSubmit={handleSubmitComplete}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#0d1428] rounded-2xl border border-[#2b3a67] shadow-2xl overflow-hidden text-white"
            role="dialog"
            aria-modal="true"
          >
            <div className="px-5 py-4 border-b border-[#1b2542] bg-[#080d1a] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-bold font-sora">Complete &amp; Rate Assignment</h3>
              </div>
              <button
                type="button"
                onClick={() => !isSubmittingComplete && setCompleteModalTarget(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="p-3 rounded-xl bg-[#080d1a] border border-[#1b2542] space-y-0.5">
                <p className="font-semibold text-white">{completeModalTarget.agent_name}</p>
                <p className="text-slate-400">{completeModalTarget.task_name}</p>
              </div>

              <div className="space-y-1.5">
                <label className="font-semibold text-slate-300 block">
                  Performance Rating
                </label>
                <div className="flex items-center gap-2">
                  {[1, 2, 3, 4, 5].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setRatingValue(val)}
                      aria-label={`Rate ${val} stars`}
                      className="p-1 cursor-pointer"
                    >
                      <Star
                        className={`w-5 h-5 ${
                          val <= ratingValue
                            ? 'fill-amber-400 text-amber-400'
                            : 'text-slate-600'
                        }`}
                      />
                    </button>
                  ))}
                  <span className="ml-1 text-sm font-bold text-amber-300">
                    {ratingValue.toFixed(1)} / 5.0
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="font-semibold text-slate-300 block">
                  Completion Feedback (Shown in Agent Past Tasks)
                </label>
                <textarea
                  rows={3}
                  value={completionNotes}
                  onChange={(e) => setCompletionNotes(e.target.value)}
                  placeholder="Optional summary of quality, timeliness, and communication..."
                  className="w-full px-3 py-2 rounded-xl bg-[#080d1a] border border-[#24335c] text-white placeholder:text-slate-500"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-[#1b2542] bg-[#080d1a] flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isSubmittingComplete}
                onClick={() => setCompleteModalTarget(null)}
                className="px-3.5 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmittingComplete}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer disabled:opacity-50"
              >
                {isSubmittingComplete ? 'Saving...' : 'Mark Completed'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Cancel Assignment Modal */}
      {cancelModalTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs"
          onClick={() => !isSubmittingCancel && setCancelModalTarget(null)}
        >
          <form
            onSubmit={handleSubmitCancel}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#0d1428] rounded-2xl border border-[#2b3a67] shadow-2xl overflow-hidden text-white"
            role="dialog"
            aria-modal="true"
          >
            <div className="px-5 py-4 border-b border-[#1b2542] bg-[#080d1a] flex items-center justify-between">
              <h3 className="text-sm font-bold font-sora text-rose-300">Cancel Assignment</h3>
              <button
                type="button"
                onClick={() => !isSubmittingCancel && setCancelModalTarget(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs">
              <p className="text-slate-300">
                Cancel active assignment for{' '}
                <strong className="text-white">{cancelModalTarget.agent_name}</strong> on{' '}
                <strong className="text-white">{cancelModalTarget.task_name}</strong>? The slot will reopen for selection.
              </p>
              <textarea
                rows={3}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Reason for cancellation (optional)"
                className="w-full px-3 py-2 rounded-xl bg-[#080d1a] border border-[#24335c] text-white placeholder:text-slate-500"
              />
            </div>

            <div className="px-5 py-3.5 border-t border-[#1b2542] bg-[#080d1a] flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isSubmittingCancel}
                onClick={() => setCancelModalTarget(null)}
                className="px-3.5 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
              >
                Keep Active
              </button>
              <button
                type="submit"
                disabled={isSubmittingCancel}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer disabled:opacity-50"
              >
                {isSubmittingCancel ? 'Cancelling...' : 'Confirm Cancellation'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
