import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Search,
  Star,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { adminService } from '../services/adminService';
import { AssignmentConfirmationModal } from '../components/admin/AssignmentConfirmationModal';
import { CandidateProfileDrawer } from '../components/admin/CandidateProfileDrawer';

const ITEMS_PER_PAGE = 6;

const formatShortDate = (isoString) => {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
};

const formatContextCompensation = (task) => {
  if (!task) return '';
  if (task.payout) {
    return task.payment_type === 'Fixed Budget'
      ? `${task.payout} fixed`
      : task.payout;
  }
  const curr = task.currency || 'KES';
  if (task.fixed_budget != null) {
    return `${curr} ${Number(task.fixed_budget).toLocaleString()} fixed`;
  }
  if (task.hourly_rate_min != null) {
    return `${curr} ${Number(task.hourly_rate_min).toLocaleString()} / hr`;
  }
  return task.payment_type || '';
};

export const TaskApplicantsPage = () => {
  const { taskId } = useParams();
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  const [task, setTask] = useState(null);
  const [applicants, setApplicants] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [activeTab, setActiveTab] = useState('all'); // 'all' | 'shortlisted' | 'assigned'
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('newest');
  const [currentPage, setCurrentPage] = useState(1);

  const [drawerApplicantId, setDrawerApplicantId] = useState(null);
  const [pendingAssignApplicant, setPendingAssignApplicant] = useState(null);
  const [isAssignSubmitting, setIsAssignSubmitting] = useState(false);
  const [assignError, setAssignError] = useState(null);
  const [assignUnmetReqs, setAssignUnmetReqs] = useState([]);
  const [isActionLoading, setIsActionLoading] = useState(false);

  const [toastMessage, setToastMessage] = useState(null);

  const cleanOfficerName = (user?.full_name || user?.fullName || 'Workforce Officer')
    .replace(/\s*\(Verified\)/gi, '')
    .trim();
  const officerInitials = cleanOfficerName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('') || 'WO';

  const showToast = (msg) => {
    setToastMessage(msg);
    window.setTimeout(() => setToastMessage(null), 4500);
  };

  const fetchApplicantsData = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setIsLoading(true);
    setLoadError(null);
    try {
      const [taskRes, appsRes] = await Promise.all([
        adminService.getTask(taskId),
        adminService.getTaskApplicants(taskId),
      ]);
      if (taskRes?.data) {
        setTask(taskRes.data);
      }
      setApplicants(Array.isArray(appsRes?.data) ? appsRes.data : []);
    } catch (err) {
      setLoadError(err?.message || 'Unable to load applicants for this task.');
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, [taskId]);

  useEffect(() => {
    let isMounted = true;
    const loadInitialData = async () => {
      try {
        const [taskRes, appsRes] = await Promise.all([
          adminService.getTask(taskId),
          adminService.getTaskApplicants(taskId),
        ]);
        if (!isMounted) return;
        if (taskRes?.data) {
          setTask(taskRes.data);
        }
        setApplicants(Array.isArray(appsRes?.data) ? appsRes.data : []);
      } catch (err) {
        if (!isMounted) return;
        setLoadError(err?.message || 'Unable to load applicants for this task.');
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    };
    loadInitialData();
    return () => {
      isMounted = false;
    };
  }, [taskId]);

  const counts = useMemo(() => {
    const allCount = applicants.length;
    const shortlistedCount = applicants.filter((a) => a.status === 'Shortlisted').length;
    const assignedCount = applicants.filter(
      (a) => a.status === 'Assigned' || a.assignment_status === 'ASSIGNED'
    ).length;
    return { allCount, shortlistedCount, assignedCount };
  }, [applicants]);

  const positionsCount = Math.max(1, Number(task?.positions_count || 1));
  const filledPositions =
    task?.assigned_count !== undefined && task?.assigned_count !== null
      ? Number(task.assigned_count)
      : counts.assignedCount;

  const filteredAndSorted = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const list = applicants.filter((app) => {
      if (activeTab === 'shortlisted' && app.status !== 'Shortlisted') return false;
      if (
        activeTab === 'assigned' &&
        app.status !== 'Assigned' &&
        app.assignment_status !== 'ASSIGNED'
      ) {
        return false;
      }
      if (query) {
        const nameMatch = (app.full_name || '').toLowerCase().includes(query);
        const emailMatch = (app.email || '').toLowerCase().includes(query);
        if (!nameMatch && !emailMatch) return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'suitability_desc') {
        const fitDiff =
          Number(b.suitability_score ?? -1) - Number(a.suitability_score ?? -1);
        if (fitDiff !== 0) return fitDiff;
      } else if (sortBy === 'past_tasks_desc') {
        const pastDiff =
          Number(b.past_tasks_count ?? 0) - Number(a.past_tasks_count ?? 0);
        if (pastDiff !== 0) return pastDiff;
      } else if (sortBy === 'rating_desc') {
        const rateDiff =
          Number(b.average_rating ?? -1) - Number(a.average_rating ?? -1);
        if (rateDiff !== 0) return rateDiff;
      }
      const dateA = new Date(a.applied_at || 0).getTime();
      const dateB = new Date(b.applied_at || 0).getTime();
      if (dateB !== dateA) return dateB - dateA;
      return Number(b.application_id || 0) - Number(a.application_id || 0);
    });
    return sorted;
  }, [applicants, activeTab, searchQuery, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const pageStartIndex = (safePage - 1) * ITEMS_PER_PAGE;
  const paginatedApplicants = filteredAndSorted.slice(
    pageStartIndex,
    pageStartIndex + ITEMS_PER_PAGE
  );

  const drawerApplicant = useMemo(
    () => applicants.find((a) => a.application_id === drawerApplicantId) || null,
    [applicants, drawerApplicantId]
  );

  const handleTabChange = (nextTab) => {
    setActiveTab(nextTab);
    setCurrentPage(1);
  };

  const handleShortlist = async (applicationId) => {
    setIsActionLoading(true);
    try {
      await adminService.updateApplicationStatus(applicationId, 'Shortlisted');
      await fetchApplicantsData({ silent: true });
      showToast('Candidate shortlisted for final review.');
    } catch (err) {
      showToast(err?.data?.error || err?.message || 'Failed to shortlist candidate.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleReject = async (applicationId, notes) => {
    setIsActionLoading(true);
    try {
      await adminService.updateApplicationStatus(applicationId, 'Rejected', notes);
      await fetchApplicantsData({ silent: true });
      showToast('Application marked as not selected.');
    } catch (err) {
      showToast(err?.data?.error || err?.message || 'Failed to update application.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleOpenSelectModal = (applicant) => {
    setAssignError(null);
    setAssignUnmetReqs([]);
    setPendingAssignApplicant(applicant);
  };

  const handleConfirmAssignment = async (payload) => {
    if (!pendingAssignApplicant) return;
    setIsAssignSubmitting(true);
    setAssignError(null);
    setAssignUnmetReqs([]);
    try {
      await adminService.assignTaskApplication(
        pendingAssignApplicant.application_id,
        payload
      );
      setPendingAssignApplicant(null);
      setDrawerApplicantId(null);
      await fetchApplicantsData({ silent: true });
      showToast(`Assigned task to ${pendingAssignApplicant.full_name}.`);
    } catch (err) {
      setAssignError(err?.data?.error || err?.message || 'Failed to assign candidate.');
      setAssignUnmetReqs(err?.data?.unmet_requirements || []);
    } finally {
      setIsAssignSubmitting(false);
    }
  };

  const handleCompleteAssignment = async (assignmentId, notes, rating) => {
    setIsActionLoading(true);
    try {
      await adminService.completeTaskAssignment(assignmentId, notes, rating);
      await fetchApplicantsData({ silent: true });
      showToast('Assignment marked completed and rating saved.');
    } catch (err) {
      showToast(err?.data?.error || err?.message || 'Failed to complete assignment.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleCancelAssignment = async (assignmentId, reason) => {
    setIsActionLoading(true);
    try {
      await adminService.cancelTaskAssignment(assignmentId, reason);
      await fetchApplicantsData({ silent: true });
      showToast('Assignment cancelled and slot reopened.');
    } catch (err) {
      showToast(err?.data?.error || err?.message || 'Failed to cancel assignment.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleScheduleLiveCheck = async (applicationId, payload) => {
    setIsActionLoading(true);
    try {
      await adminService.scheduleLiveCheck(applicationId, payload);
      await fetchApplicantsData({ silent: true });
      showToast('Live verification check scheduled.');
    } catch (err) {
      showToast(err?.data?.error || err?.message || 'Failed to schedule live check.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleCompleteLiveCheck = async (applicationId, payload) => {
    setIsActionLoading(true);
    try {
      await adminService.completeLiveCheck(applicationId, payload);
      await fetchApplicantsData({ silent: true });
      showToast(`Live verification recorded as ${payload.outcome}.`);
    } catch (err) {
      showToast(err?.data?.error || err?.message || 'Failed to update live check.');
    } finally {
      setIsActionLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#060a14] text-[#e8ebf7] font-sans flex flex-col">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-20 right-6 z-50 bg-[#0d1428] text-white px-4 py-3 rounded-xl shadow-2xl border border-[#2b3a67] flex items-center gap-2.5 text-xs sm:text-sm animate-in slide-in-from-top-3 duration-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="text-slate-400 hover:text-white ml-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Minimal Top Bar */}
      <header className="h-16 bg-[#080d1a]/95 border-b border-[#1b2542] px-4 sm:px-8 flex items-center justify-between sticky top-0 z-30 backdrop-blur-md">
        <Link
          to="/workforce/dashboard?tab=tasks"
          className="flex items-center gap-3 select-none"
        >
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#4b5bd8] to-[#6f7dff] flex items-center justify-center shadow-lg shadow-indigo-500/20 text-white font-bold text-sm font-sora">
            V
          </div>
          <div>
            <p className="font-sora text-sm sm:text-base font-bold text-white leading-none">
              VerifyMesh
            </p>
            <p className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase mt-1">
              WORKFORCE OFFICER
            </p>
          </div>
        </Link>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={logout}
            title={`${cleanOfficerName} (Click to sign out)`}
            className="w-9 h-9 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 text-white font-bold text-xs flex items-center justify-center shadow-sm cursor-pointer"
          >
            {officerInitials}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-8 py-7 space-y-5">
        {/* Back Button + Page Title */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <button
            type="button"
            onClick={() => navigate('/workforce/dashboard?tab=tasks')}
            className="self-start inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#0d1428] hover:bg-[#131d38] border border-[#1f2b4d] text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Tasks</span>
          </button>

          <div>
            <h1 className="text-xl sm:text-2xl font-bold font-sora text-white leading-tight">
              Review Applicants
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              See who applied, inspect their profiles and select the best fit.
            </p>
          </div>
        </div>

        {/* Single-Line Task Context Bar */}
        {task && (
          <div className="px-5 py-3.5 rounded-2xl bg-[#0b1020] border border-[#1b2542] flex flex-wrap items-center gap-x-5 gap-y-2 text-xs sm:text-sm">
            <span className="font-bold text-white font-sora">{task.task_name}</span>
            {task.category_name && (
              <span className="text-slate-400">{task.category_name}</span>
            )}
            {formatContextCompensation(task) && (
              <span className="font-semibold text-white">
                {formatContextCompensation(task)}
              </span>
            )}
            {task.expected_duration && (
              <span className="text-slate-300 font-medium">{task.expected_duration}</span>
            )}
            <span className="text-slate-300 font-medium">
              {filledPositions} of {positionsCount} position{positionsCount === 1 ? '' : 's'} filled
            </span>
          </div>
        )}

        {/* Applicants Card */}
        <div className="rounded-2xl bg-[#0b1020] border border-[#1b2542] overflow-hidden shadow-xl">
          {/* Status Tabs */}
          <div className="px-5 pt-2 border-b border-[#1b2542] flex items-center gap-6 overflow-x-auto">
            {[
              { id: 'all', label: 'All applicants', count: counts.allCount },
              { id: 'shortlisted', label: 'Shortlisted', count: counts.shortlistedCount },
              { id: 'assigned', label: 'Assigned', count: counts.assignedCount },
            ].map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleTabChange(tab.id)}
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

          {/* Search & Sort Controls */}
          <div className="px-5 py-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3 border-b border-[#141d38]">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Search by name"
                className="w-full pl-10 pr-4 py-2 rounded-xl bg-[#080d1a] border border-[#1f2b4d] focus:border-[#5a69f0] focus:outline-none text-xs sm:text-sm text-white placeholder:text-slate-500"
              />
            </div>
            <select
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Sort applicants"
              className="px-3.5 py-2 rounded-xl bg-[#080d1a] border border-[#1f2b4d] focus:border-[#5a69f0] focus:outline-none text-xs sm:text-sm text-slate-200 cursor-pointer"
            >
              <option value="newest">Newest applications</option>
              <option value="suitability_desc">Highest suitability</option>
              <option value="past_tasks_desc">Most past tasks</option>
              <option value="rating_desc">Highest rating</option>
            </select>
          </div>

          {/* Table Content */}
          {isLoading ? (
            <div className="py-16 text-center text-xs sm:text-sm text-slate-400">
              Loading applicants...
            </div>
          ) : loadError ? (
            <div className="py-14 px-6 text-center space-y-3">
              <AlertCircle className="w-7 h-7 text-rose-400 mx-auto" />
              <p className="text-sm text-rose-300">{loadError}</p>
              <button
                type="button"
                onClick={() => fetchApplicantsData()}
                className="px-4 py-2 rounded-xl bg-[#151f38] hover:bg-[#1e2c4f] text-xs font-semibold text-white border border-[#2b3a67] cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : paginatedApplicants.length === 0 ? (
            <div className="py-16 px-6 text-center text-xs sm:text-sm text-slate-400">
              {applicants.length === 0
                ? 'No candidates have applied to this task yet.'
                : 'No applicants match your current filter.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#1b2542] text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <th className="py-3.5 px-5">Candidate</th>
                    <th className="py-3.5 px-4">Suitability (Advisory)</th>
                    <th className="py-3.5 px-4">Past Tasks</th>
                    <th className="py-3.5 px-4">Rating</th>
                    <th className="py-3.5 px-5 text-right">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#141d38] text-xs sm:text-sm">
                  {paginatedApplicants.map((app) => {
                    const isEligible = Boolean(app.meets_prerequisites);
                    const isAssignedRow =
                      app.status === 'Assigned' && app.assignment_status === 'ASSIGNED';
                    const isTerminalRow =
                      app.status === 'Assigned' ||
                      app.status === 'Rejected' ||
                      app.status === 'Withdrawn';
                    const remainingPositions = Math.max(0, positionsCount - filledPositions);
                    const canSelectRow =
                      !isTerminalRow &&
                      isEligible &&
                      task?.status === 'ACTIVE' &&
                      remainingPositions > 0;

                    const suitPct =
                      app.suitability_percent !== null && app.suitability_percent !== undefined
                        ? Math.round(Number(app.suitability_percent))
                        : null;
                    const pastCount = Number(app.past_tasks_count || 0);
                    const avgRating =
                      app.average_rating !== null && app.average_rating !== undefined
                        ? Number(app.average_rating).toFixed(1)
                        : null;

                    return (
                      <tr
                        key={app.application_id}
                        className="hover:bg-[#0f172e]/70 transition-colors"
                      >
                        {/* Candidate */}
                        <td className="py-4 px-5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-white">
                              {app.full_name}
                            </span>
                            {isAssignedRow && (
                              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-950/70 text-emerald-400 border border-emerald-500/35">
                                Assigned
                              </span>
                            )}
                            {app.status === 'Shortlisted' && (
                              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-950/70 text-indigo-300 border border-indigo-500/35">
                                Shortlisted
                              </span>
                            )}
                            {app.status === 'Under Review' && (
                              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-950/60 text-amber-300 border border-amber-500/35">
                                Under Review
                              </span>
                            )}
                            {app.status === 'Rejected' && (
                              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-950/60 text-rose-300 border border-rose-500/35">
                                Rejected
                              </span>
                            )}
                            {!isEligible && app.status !== 'Rejected' && (
                              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-950/50 text-rose-300 border border-rose-500/30">
                                Ineligible
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-400 mt-1">
                            Applied {formatShortDate(app.applied_at)}
                          </p>
                        </td>

                        {/* Suitability (Advisory) */}
                        <td className="py-4 px-4">
                          {isEligible && suitPct !== null ? (
                            <div className="flex items-center gap-3 min-w-[130px]">
                              <div className="w-20 h-1.5 rounded-full bg-[#1a2547] overflow-hidden shrink-0">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-[#5a69f0] to-[#7c8cff]"
                                  style={{ width: `${Math.min(100, Math.max(4, suitPct))}%` }}
                                />
                              </div>
                              <span className="font-bold text-white text-xs sm:text-sm">
                                {suitPct}%
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-500">
                              {isEligible ? 'Pending' : 'Blocked'}
                            </span>
                          )}
                        </td>

                        {/* Past Tasks */}
                        <td className="py-4 px-4">
                          {pastCount > 0 ? (
                            <span className="font-semibold text-white">{pastCount}</span>
                          ) : (
                            <span className="text-xs text-slate-500">None yet</span>
                          )}
                        </td>

                        {/* Rating */}
                        <td className="py-4 px-4">
                          {avgRating ? (
                            <div className="inline-flex items-center gap-1">
                              <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                              <span className="font-bold text-white">{avgRating}</span>
                              <span className="text-xs text-slate-400">
                                ({app.rated_tasks_count || pastCount})
                              </span>
                            </div>
                          ) : (
                            <span className="text-slate-500">&mdash;</span>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="py-4 px-5">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setDrawerApplicantId(app.application_id)}
                              className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-[#10182f] hover:bg-[#192447] text-slate-200 border border-[#24335c] transition-colors cursor-pointer"
                            >
                              View profile
                            </button>
                            {!isTerminalRow && (
                              <button
                                type="button"
                                disabled={!canSelectRow || isActionLoading}
                                onClick={() => handleOpenSelectModal(app)}
                                title={
                                  !isEligible
                                    ? 'Stage 1 prerequisites not yet met'
                                    : remainingPositions <= 0
                                    ? 'All task positions are filled'
                                    : 'Select and assign candidate'
                                }
                                className="px-4 py-1.5 rounded-xl text-xs font-semibold bg-gradient-to-r from-[#5a69f0] to-[#6e7cf8] hover:from-[#6775f5] hover:to-[#7b89ff] text-white shadow-sm transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                              >
                                Select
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

          {/* Pagination Footer */}
          {!isLoading && !loadError && filteredAndSorted.length > 0 && (
            <div className="px-5 py-3.5 border-t border-[#1b2542] flex items-center justify-between gap-4 text-xs text-slate-400">
              <span>
                Showing {pageStartIndex + 1}&ndash;
                {Math.min(pageStartIndex + ITEMS_PER_PAGE, filteredAndSorted.length)} of{' '}
                {filteredAndSorted.length}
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
      </main>

      {/* Slide-over Candidate Profile Drawer */}
      <CandidateProfileDrawer
        applicant={drawerApplicant}
        task={task}
        isOpen={Boolean(drawerApplicant)}
        onClose={() => setDrawerApplicantId(null)}
        onShortlist={handleShortlist}
        onReject={handleReject}
        onSelectCandidate={handleOpenSelectModal}
        onCompleteAssignment={handleCompleteAssignment}
        onCancelAssignment={handleCancelAssignment}
        onScheduleLiveCheck={handleScheduleLiveCheck}
        onCompleteLiveCheck={handleCompleteLiveCheck}
        isActionLoading={isActionLoading}
      />

      {/* Formal Assignment Confirmation Modal */}
      <AssignmentConfirmationModal
        isOpen={Boolean(pendingAssignApplicant)}
        applicant={pendingAssignApplicant}
        task={task}
        officer={user}
        onClose={() => {
          if (!isAssignSubmitting) {
            setPendingAssignApplicant(null);
            setAssignError(null);
            setAssignUnmetReqs([]);
          }
        }}
        onConfirm={handleConfirmAssignment}
        isSubmitting={isAssignSubmitting}
        serverError={assignError}
        serverUnmetRequirements={assignUnmetReqs}
      />
    </div>
  );
};
