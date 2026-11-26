import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { 
  LayoutGrid, 
  User, 
  ListChecks, 
  ShieldCheck, 
  CheckCircle2, 
  Clock, 
  AlertCircle, 
  AlertTriangle,
  LogOut, 
  Bell, 
  ChevronDown, 
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Info,
  Check, 
  ArrowRight, 
  Sparkles, 
  RotateCcw, 
  Briefcase, 
  Award,
  ExternalLink,
  X,
  HelpCircle,
  Trash2,
  UserCheck,
  Mail,
  Phone,
  Users,
  XCircle,
  BrainCircuit,
  Shield,
  Video,
  FileText,
  ArrowUpDown
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BrandLogo } from '../components/auth/BrandLogo';
import { Button } from '../components/ui/Button';
import { Modal } from '../components/ui/Modal';
import { Alert } from '../components/ui/Alert';
import { adminService } from '../services/adminService';
import { ActiveSessionsPanel } from '../components/common/ActiveSessionsPanel';
import { ChangePasswordPanel } from '../components/common/ChangePasswordPanel';
import { AssignmentConfirmationModal } from '../components/admin/AssignmentConfirmationModal';
import { AssignmentsTablePanel } from '../components/admin/AssignmentsTablePanel';
import { AgentDossierModal } from '../components/admin/AgentDossierModal';

const VALID_TABS = ['overview', 'agents', 'tasks', 'assignments', 'verifications'];

export const AdminDashboard = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const resolveTabParam = (tabParam) => {
    if (tabParam === 'reviews') return 'assignments';
    return VALID_TABS.includes(tabParam) ? tabParam : 'overview';
  };

  // Navigation tab derived from ?tab=... so redirects and refreshes preserve the requested tab
  const activeTab = resolveTabParam(searchParams.get('tab'));

  const selectTab = (tabId) => {
    const nextTab = resolveTabParam(tabId);
    setSearchParams(nextTab === 'overview' ? {} : { tab: nextTab }, { replace: true });
  };
  const [toastMessage, setToastMessage] = useState(null);

  // Sidebar collapsible state matching AgentDashboard and ProfilePage
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);

  // Loading & error states
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  // Data states
  const [overviewData, setOverviewData] = useState(null);
  const [agentsList, setAgentsList] = useState([]);
  const [tasksList, setTasksList] = useState([]);
  const [taskMetadata, setTaskMetadata] = useState({ categories: [], certifications: [], skills: [] });
  const [assessmentsList, setAssessmentsList] = useState([]);
  const [reviewsList, setReviewsList] = useState([]);
  const [assignmentsList, setAssignmentsList] = useState([]);
  const [verificationsData, setVerificationsData] = useState({ certifications: [], experiences: [] });
  const [isReviewingAction, setIsReviewingAction] = useState(false);
  const [rejectionModal, setRejectionModal] = useState({
    isOpen: false,
    type: null, // 'certification' | 'experience'
    id: null,
    title: '',
    reason: ''
  });

  // Filter & Search states
  const [agentSearch, setAgentSearch] = useState('');
  const [agentStatusFilter, setAgentStatusFilter] = useState('ALL');
  const [agentCompFilter, setAgentCompFilter] = useState('ALL');

  const [taskSearch, setTaskSearch] = useState('');
  const [taskCategoryFilter, setTaskCategoryFilter] = useState('ALL');
  const [taskStatusFilter, setTaskStatusFilter] = useState('ALL');

  const [assessmentSearch, setAssessmentSearch] = useState('');
  const [assessmentResultFilter, setAssessmentResultFilter] = useState('ALL');
  const [assessmentCompFilter, setAssessmentCompFilter] = useState('ALL');

  const [reviewStatusFilter, setReviewStatusFilter] = useState('ALL');
  const [reviewEligibilityFilter, setReviewEligibilityFilter] = useState('ALL');

  // Modal states
  const [selectedAgent, setSelectedAgent] = useState(null);
  const [selectedAgentProfile, setSelectedAgentProfile] = useState(null);
  const [isLoadingAgentProfile, setIsLoadingAgentProfile] = useState(false);
  const [agentModalTab, setAgentModalTab] = useState('overview'); // 'overview' | 'experience' | 'certifications' | 'assessments'
  const [isAgentModalOpen, setIsAgentModalOpen] = useState(false);

  const openAgentModal = async (agent) => {
    setSelectedAgent(agent);
    setSelectedAgentProfile(null);
    setAgentModalTab('overview');
    setIsAgentModalOpen(true);
    setIsLoadingAgentProfile(true);
    try {
      const res = await adminService.getAgentProfile(agent.agent_id);
      if (res?.data) {
        setSelectedAgentProfile(res.data);
      }
    } catch (err) {
      console.warn('Could not load detailed agent profile:', err);
    } finally {
      setIsLoadingAgentProfile(false);
    }
  };

  const [selectedAssessment, setSelectedAssessment] = useState(null);
  const [isAssessmentModalOpen, setIsAssessmentModalOpen] = useState(false);

  const [selectedReview, setSelectedReview] = useState(null);
  const [reviewDetail, setReviewDetail] = useState(null);
  const [isLoadingReviewDetail, setIsLoadingReviewDetail] = useState(false);
  const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
  const [reviewActionComment, setReviewActionComment] = useState('');
  const [isSubmittingReviewDecision, setIsSubmittingReviewDecision] = useState(false);

  // Delete Task Modal State
  const [taskToDelete, setTaskToDelete] = useState(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isDeletingTask, setIsDeletingTask] = useState(false);

  // Task Applicants Modal State
  const [isApplicantsModalOpen, setIsApplicantsModalOpen] = useState(false);
  const [selectedTaskForApplicants, setSelectedTaskForApplicants] = useState(null);
  const [taskApplicants, setTaskApplicants] = useState([]);
  const [isLoadingApplicants, setIsLoadingApplicants] = useState(false);
  const [isActionProcessing, setIsActionProcessing] = useState(false);
  const [expandedCompetencies, setExpandedCompetencies] = useState({});
  const [assignConfirmModal, setAssignConfirmModal] = useState({
    isOpen: false,
    applicant: null,
    error: null,
    unmetRequirements: [],
  });
  const [assignmentActionForm, setAssignmentActionForm] = useState({
    type: null, // 'complete' | 'cancel'
    applicationId: null,
    assignmentId: null,
    notes: '',
  });
  const [liveCheckForm, setLiveCheckForm] = useState({
    applicationId: null,
    scheduledAt: '',
    meetingUrl: '',
    notes: '',
  });
  const [liveCheckOutcomeNotes, setLiveCheckOutcomeNotes] = useState({});
  const [isMySessionsOpen, setIsMySessionsOpen] = useState(false);
  const [expandedTaskDescriptions, setExpandedTaskDescriptions] = useState({});
  const [taskToCancel, setTaskToCancel] = useState(null);
  const [applicantSortBy, setApplicantSortBy] = useState('fit_desc');
  const [applicantEligibilityFilter, setApplicantEligibilityFilter] = useState('ALL');
  const [highlightedApplicantId, setHighlightedApplicantId] = useState(null);

  const applicantSummary = useMemo(() => {
    const total = taskApplicants.length;
    const eligibleList = taskApplicants.filter(a => Boolean(a.meets_prerequisites));
    const eligibleCount = eligibleList.length;
    const ineligibleCount = total - eligibleCount;
    const assignedCount = taskApplicants.filter(a => a.status === 'Assigned').length;
    const scoredEligible = eligibleList
      .filter(a => a.suitability_percent !== null && a.suitability_percent !== undefined)
      .sort((a, b) => (b.suitability_score ?? 0) - (a.suitability_score ?? 0));
    const topApplicant = scoredEligible.length > 0 ? scoredEligible[0] : null;
    return {
      total,
      eligibleCount,
      ineligibleCount,
      assignedCount,
      topApplicant,
    };
  }, [taskApplicants]);

  const displayedApplicants = useMemo(() => {
    const filtered = taskApplicants.filter(app => {
      if (applicantEligibilityFilter === 'ELIGIBLE') return Boolean(app.meets_prerequisites);
      if (applicantEligibilityFilter === 'INELIGIBLE') return !app.meets_prerequisites;
      return true;
    });

    const getAppliedTimestamp = (app) => {
      if (!app?.applied_at) return 0;
      const ms = new Date(app.applied_at).getTime();
      return Number.isNaN(ms) ? 0 : ms;
    };

    return [...filtered].sort((a, b) => {
      const aEligible = a.meets_prerequisites ? 1 : 0;
      const bEligible = b.meets_prerequisites ? 1 : 0;
      const aFit = a.meets_prerequisites && a.suitability_score !== null && a.suitability_score !== undefined
        ? Number(a.suitability_score)
        : -1;
      const bFit = b.meets_prerequisites && b.suitability_score !== null && b.suitability_score !== undefined
        ? Number(b.suitability_score)
        : -1;
      const aScore = a.latest_score !== null && a.latest_score !== undefined ? Number(a.latest_score) : -1;
      const bScore = b.latest_score !== null && b.latest_score !== undefined ? Number(b.latest_score) : -1;
      const aExp = Number(a.experience_months ?? 0);
      const bExp = Number(b.experience_months ?? 0);

      if (applicantSortBy === 'score_desc') {
        if (bScore !== aScore) return bScore - aScore;
        if (bFit !== aFit) return bFit - aFit;
        return bExp - aExp;
      }
      if (applicantSortBy === 'exp_desc') {
        if (bExp !== aExp) return bExp - aExp;
        if (bFit !== aFit) return bFit - aFit;
        return bScore - aScore;
      }
      if (applicantSortBy === 'applied_desc') {
        const diff = getAppliedTimestamp(b) - getAppliedTimestamp(a);
        if (diff !== 0) return diff;
        return (b.application_id || 0) - (a.application_id || 0);
      }

      // Default: 'fit_desc' — Stage 1-eligible scored candidates highest Fit % first
      if (bEligible !== aEligible) return bEligible - aEligible;
      if (bFit !== aFit) return bFit - aFit;
      if (bScore !== aScore) return bScore - aScore;
      if (bExp !== aExp) return bExp - aExp;
      return (a.application_id || 0) - (b.application_id || 0);
    });
  }, [taskApplicants, applicantEligibilityFilter, applicantSortBy]);

  const scrollToApplicantCard = (applicationId) => {
    setHighlightedApplicantId(applicationId);
    const el = document.getElementById(`applicant-card-${applicationId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    setTimeout(() => {
      setHighlightedApplicantId(prev => (prev === applicationId ? null : prev));
    }, 2200);
  };

  const toggleCompetencyBreakdown = (appId) => {
    setExpandedCompetencies(prev => ({ ...prev, [appId]: !prev[appId] }));
  };

  // Fetch all initial data
  const fetchData = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [overviewRes, agentsRes, tasksRes, metaRes, assessmentsRes, reviewsRes, assignmentsRes, verifsRes, retakesRes] = await Promise.all([
        adminService.getOverview().catch(() => null),
        adminService.getAgents().catch(() => null),
        adminService.getTasks().catch(() => null),
        adminService.getTaskMetadata().catch(() => null),
        adminService.getAssessments().catch(() => null),
        adminService.getReviews().catch(() => null),
        adminService.getAllAssignments().catch(() => null),
        adminService.getPendingVerifications().catch(() => null),
        adminService.getRetakeRequests().catch(() => null)
      ]);

      if (overviewRes?.data) setOverviewData(overviewRes.data);
      if (agentsRes?.data) setAgentsList(agentsRes.data);
      if (tasksRes?.data) setTasksList(tasksRes.data);
      if (metaRes?.data) setTaskMetadata(metaRes.data);
      if (assessmentsRes?.data) setAssessmentsList(assessmentsRes.data);
      if (reviewsRes?.data) setReviewsList(reviewsRes.data);
      if (assignmentsRes?.data) setAssignmentsList(assignmentsRes.data);
      if (verifsRes?.data) setVerificationsData(verifsRes.data);
      if (retakesRes?.data) setRetakeRequests(retakesRes.data);
    } catch (err) {
      setError('Failed to load dashboard data. Please check connection and server status.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCompleteAssignmentFromPanel = async (assignmentId, notes, rating) => {
    try {
      await adminService.completeTaskAssignment(assignmentId, notes, rating);
      const [asgRes, tasksRes] = await Promise.all([
        adminService.getAllAssignments().catch(() => null),
        adminService.getTasks().catch(() => null),
      ]);
      if (asgRes?.data) setAssignmentsList(asgRes.data);
      if (tasksRes?.data) setTasksList(tasksRes.data);
      showToast('Assignment marked completed and rating saved.');
    } catch (err) {
      showToast(err?.data?.error || err?.message || 'Failed to complete assignment.');
    }
  };

  const handleCancelAssignmentFromPanel = async (assignmentId, reason) => {
    try {
      await adminService.cancelTaskAssignment(assignmentId, reason);
      const [asgRes, tasksRes] = await Promise.all([
        adminService.getAllAssignments().catch(() => null),
        adminService.getTasks().catch(() => null),
      ]);
      if (asgRes?.data) setAssignmentsList(asgRes.data);
      if (tasksRes?.data) setTasksList(tasksRes.data);
      showToast('Assignment cancelled and slot reopened.');
    } catch (err) {
      showToast(err?.data?.error || err?.message || 'Failed to cancel assignment.');
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const [retakeRequests, setRetakeRequests] = useState([]);
  const [retakeReviewModal, setRetakeReviewModal] = useState({ isOpen: false, request: null, decision: 'DENIED', notes: '' });

  // Verification Review Action Handlers
  const handleReviewRetake = async (requestId, decision, notes = '') => {
    setIsReviewingAction(true);
    try {
      const res = await adminService.reviewRetakeRequest(requestId, decision, notes);
      showToast(res?.message || `Retake request ${decision.toLowerCase()}.`);
      setRetakeReviewModal({ isOpen: false, request: null, decision: 'DENIED', notes: '' });
      await fetchData();
    } catch (err) {
      showToast(err?.message || err?.response?.data?.error || 'Failed to process retake request.');
    } finally {
      setIsReviewingAction(false);
    }
  };

  const handleInspectCertDocument = async (certId) => {
    try {
      const { blob } = await adminService.fetchCertificateDocument(certId);
      const blobUrl = URL.createObjectURL(blob);
      window.open(blobUrl, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    } catch (err) {
      showToast(err?.message || 'Unable to open certificate document.');
    }
  };

  const handleApproveCertification = async (certId) => {
    setIsReviewingAction(true);
    try {
      const res = await adminService.reviewCertification(certId, 'VERIFIED');
      showToast(res?.message || 'Certification verified successfully.');
      await fetchData();
    } catch (err) {
      showToast(err?.response?.data?.error || 'Failed to approve certification.');
    } finally {
      setIsReviewingAction(false);
    }
  };

  const handleApproveExperience = async (expId) => {
    setIsReviewingAction(true);
    try {
      const res = await adminService.reviewExperience(expId, 'VERIFIED');
      showToast(res?.message || 'Work experience verified successfully.');
      await fetchData();
    } catch (err) {
      showToast(err?.response?.data?.error || 'Failed to approve work experience.');
    } finally {
      setIsReviewingAction(false);
    }
  };

  const handleOpenRejectModal = (type, id, title) => {
    setRejectionModal({
      isOpen: true,
      type,
      id,
      title,
      reason: ''
    });
  };

  const handleSubmitRejection = async () => {
    if (!rejectionModal.reason.trim()) {
      showToast('Please provide a reason for rejection.');
      return;
    }
    setIsReviewingAction(true);
    try {
      if (rejectionModal.type === 'certification') {
        const res = await adminService.reviewCertification(rejectionModal.id, 'REJECTED', rejectionModal.reason);
        showToast(res?.message || 'Certification marked as rejected.');
      } else {
        const res = await adminService.reviewExperience(rejectionModal.id, 'REJECTED', rejectionModal.reason);
        showToast(res?.message || 'Work experience marked as rejected.');
      }
      setRejectionModal({ isOpen: false, type: null, id: null, title: '', reason: '' });
      await fetchData();
    } catch (err) {
      showToast(err?.response?.data?.error || 'Failed to submit rejection.');
    } finally {
      setIsReviewingAction(false);
    }
  };

  // Authoritative clean officer identity
  const rawOfficerName = user?.fullName || user?.username || 'Workforce Officer';
  const officerFullName = rawOfficerName.replace(/\s*\(Verified\)/gi, '').trim();
  const officerFirstName = officerFullName.split(' ')[0] || 'Officer';
  const officerInitials = officerFullName
    ? officerFullName.split(' ').filter(Boolean).map(n => n[0]).join('').substring(0, 2).toUpperCase()
    : 'WO';

  // Operational KPI calculations
  const totalAgents = overviewData?.total_agents ?? agentsList.length;
  const activeAgents = overviewData?.active_agents ?? agentsList.filter(a => a.status === 'ACTIVE').length;
  const agentUtilizationRate = totalAgents > 0 ? Math.round((activeAgents / totalAgents) * 100) : 0;

  const totalTasks = overviewData?.total_tasks ?? tasksList.length;
  const activeTasks = overviewData?.active_tasks ?? tasksList.filter(t => t.status === 'ACTIVE').length;

  const pendingCertsCount = verificationsData.certifications?.length ?? overviewData?.pending_certifications ?? 0;
  const pendingExpsCount = verificationsData.experiences?.length ?? overviewData?.pending_experiences ?? 0;
  const pendingRetakeRequestsCount = retakeRequests.filter(r => r.status === 'PENDING').length;
  const pendingVerificationsCount = pendingCertsCount + pendingExpsCount + pendingRetakeRequestsCount;

  const pendingReviewsCount = overviewData?.pending_reviews ?? reviewsList.filter(r => r.review_status === 'PENDING').length;
  const activeAssignmentsList = assignmentsList.filter(a => a.assignment_status === 'ASSIGNED');
  const activeAssignmentsCount = activeAssignmentsList.length;
  const completedAssignmentsCount = assignmentsList.filter(a => a.assignment_status === 'COMPLETED').length;
  const totalAssessments = overviewData?.total_assessments ?? assessmentsList.length;
  const passedAssessments = overviewData?.passed_assessments ?? assessmentsList.filter(a => a.passed === 1 || a.passed === true).length;
  const passRate = totalAssessments > 0 ? Math.round((passedAssessments / totalAssessments) * 100) : 0;

  // Pipeline distribution metrics
  const appsUnderReview = overviewData?.applications_under_review ?? pendingReviewsCount;
  const appsShortlisted = overviewData?.applications_shortlisted ?? reviewsList.filter(r => r.review_status === 'APPROVED' || r.eligibility_status === 'ELIGIBLE').length;
  const appsAssigned = overviewData?.applications_assigned ?? 0;
  const appsRejected = overviewData?.applications_rejected ?? reviewsList.filter(r => r.review_status === 'REJECTED' || r.eligibility_status === 'NOT_ELIGIBLE').length;
  const totalPipelineApps = Math.max(appsUnderReview + appsShortlisted + appsAssigned + appsRejected, 1);

  // Helper for Competency Badge Styling (Obsidian Dark Theme)
  const getCompetencyBadgeStyle = (competency) => {
    switch (competency) {
      case 'ELIGIBLE':
      case 'Eligible':
      case 'COMPETENT':
      case 'ADVANCED':
      case 'Competent':
      case 'Advanced':
        return 'bg-emerald-950/60 text-emerald-300 border-emerald-500/40';
      case 'NOT_ELIGIBLE':
      case 'Not Eligible':
      case 'NEEDS_IMPROVEMENT':
      case 'Needs Improvement':
      case 'Ineligible':
        return 'bg-rose-950/60 text-rose-300 border-rose-500/40';
      case 'BASIC':
      case 'Basic':
      case 'Send to Review':
        return 'bg-amber-950/60 text-amber-300 border-amber-500/40';
      default:
        return 'bg-slate-900/60 text-slate-300 border-slate-700/50';
    }
  };

  // Helper for Task Status Badge (Obsidian Dark Theme)
  const getTaskStatusBadgeStyle = (status) => {
    switch (status) {
      case 'ACTIVE':
        return 'bg-emerald-950/60 text-emerald-300 border-emerald-500/40';
      case 'DRAFT':
        return 'bg-amber-950/60 text-amber-300 border-amber-500/40';
      case 'IN_PROGRESS':
        return 'bg-blue-950/60 text-blue-300 border-blue-500/40';
      case 'CANCELLED':
        return 'bg-rose-950/60 text-rose-300 border-rose-500/40';
      default:
        return 'bg-slate-900/60 text-slate-300 border-slate-700/50';
    }
  };

  // Helper for Eligibility Review Status Badge (Obsidian Dark Theme)
  const getReviewStatusBadgeStyle = (status) => {
    switch (status) {
      case 'APPROVED':
        return 'bg-emerald-950/60 text-emerald-300 border-emerald-500/40';
      case 'PENDING':
        return 'bg-amber-950/60 text-amber-300 border-amber-500/40';
      case 'REJECTED':
        return 'bg-rose-950/60 text-rose-300 border-rose-500/40';
      default:
        return 'bg-slate-900/60 text-slate-300 border-slate-700/50';
    }
  };

  // =====================================================================
  // TASK MANAGEMENT HANDLERS
  // =====================================================================
  const openCreateTaskModal = () => {
    navigate('/workforce/tasks/create');
  };

  const openEditTaskModal = (task) => {
    navigate(`/workforce/tasks/${task.task_id}/edit`);
  };

  const handleToggleTaskStatus = async (task, confirmedCancel = false) => {
    const isCancelling = task.status === 'ACTIVE' || task.status === 'IN_PROGRESS';
    if (isCancelling && !confirmedCancel) {
      setTaskToCancel(task);
      return;
    }
    const newStatus = isCancelling ? 'CANCELLED' : 'ACTIVE';
    try {
      await adminService.setTaskStatus(task.task_id, newStatus);
      showToast(
        newStatus === 'CANCELLED'
          ? `Task "${task.task_name}" cancelled.`
          : `Task "${task.task_name}" published as ACTIVE.`
      );
      setTaskToCancel(null);
      const tasksRes = await adminService.getTasks();
      if (tasksRes?.data) setTasksList(tasksRes.data);
    } catch (err) {
      showToast(`Error changing task status: ${err.message}`);
    }
  };

  const openDeleteTaskModal = (task) => {
    setTaskToDelete(task);
    setIsDeleteModalOpen(true);
  };

  const handleConfirmDeleteTask = async () => {
    if (!taskToDelete) return;
    setIsDeletingTask(true);
    try {
      await adminService.deleteTask(taskToDelete.task_id);
      showToast(`Task "${taskToDelete.task_name}" permanently deleted.`);
      setIsDeleteModalOpen(false);
      setTaskToDelete(null);
      const tasksRes = await adminService.getTasks();
      if (tasksRes?.data) setTasksList(tasksRes.data);
    } catch (err) {
      showToast(err?.response?.data?.error || err.message || 'Failed to delete task.');
    } finally {
      setIsDeletingTask(false);
    }
  };

  // Task Applicants Modal Handlers
  const openApplicantsModal = async (task) => {
    setApplicantSortBy('fit_desc');
    setApplicantEligibilityFilter('ALL');
    setHighlightedApplicantId(null);
    setSelectedTaskForApplicants(task);
    setIsApplicantsModalOpen(true);
    setIsLoadingApplicants(true);
    try {
      const res = await adminService.getTaskApplicants(task.task_id);
      if (res?.data) {
        setTaskApplicants(res.data);
      } else {
        setTaskApplicants([]);
      }
    } catch (err) {
      console.error('Error fetching applicants:', err);
      showToast('Failed to load applicants for this task.');
      setTaskApplicants([]);
    } finally {
      setIsLoadingApplicants(false);
    }
  };

  const openAssignConfirmation = (applicant) => {
    if (!applicant) return;
    if (!applicant.meets_prerequisites) {
      const firstUnmet =
        Array.isArray(applicant.unmet_requirements) && applicant.unmet_requirements.length > 0
          ? applicant.unmet_requirements[0]
          : 'Applicant has unmet mandatory Stage 1 requirements.';
      showToast(`Assignment blocked: ${firstUnmet}`);
      return;
    }
    setAssignConfirmModal({
      isOpen: true,
      applicant,
      error: null,
      unmetRequirements: [],
    });
  };

  const handleConfirmAssignment = async (assignmentPayload) => {
    const applicant = assignConfirmModal.applicant;
    if (!applicant) return;

    setIsActionProcessing(true);
    setAssignConfirmModal(prev => ({ ...prev, error: null, unmetRequirements: [] }));
    try {
      const res = await adminService.assignTaskApplication(
        applicant.application_id,
        assignmentPayload || {}
      );
      if (res?.success) {
        showToast(
          assignmentPayload?.override_reason
            ? 'Task formally assigned with advisory override justification logged.'
            : 'Task formally assigned and confirmed!'
        );
        setAssignConfirmModal({
          isOpen: false,
          applicant: null,
          error: null,
          unmetRequirements: [],
        });
        if (res?.data?.task_status) {
          setSelectedTaskForApplicants(prev =>
            prev
              ? {
                  ...prev,
                  status: res.data.task_status,
                  assigned_count: res.data.assigned_count,
                  remaining_positions: res.data.remaining_positions,
                }
              : prev
          );
        }
        const appsRes = await adminService.getTaskApplicants(selectedTaskForApplicants.task_id);
        if (appsRes?.data) setTaskApplicants(appsRes.data);
        const tasksRes = await adminService.getTasks();
        if (tasksRes?.data) setTasksList(tasksRes.data);
      }
    } catch (err) {
      console.error('Error assigning task:', err);
      const errData = err?.data || err?.response?.data || {};
      const errMsg = errData.error || err.message || 'Failed to assign task.';
      const unmet = Array.isArray(errData.unmet_requirements) ? errData.unmet_requirements : [];
      setAssignConfirmModal(prev => ({
        ...prev,
        error: errMsg,
        unmetRequirements: unmet,
      }));
      showToast(errMsg);
    } finally {
      setIsActionProcessing(false);
    }
  };

  const handleCompleteAssignment = async (e) => {
    if (e) e.preventDefault();
    if (!assignmentActionForm.assignmentId) return;

    setIsActionProcessing(true);
    try {
      const res = await adminService.completeTaskAssignment(
        assignmentActionForm.assignmentId,
        assignmentActionForm.notes.trim()
      );
      if (res?.success) {
        showToast('Assignment marked as completed.');
        setAssignmentActionForm({ type: null, applicationId: null, assignmentId: null, notes: '' });
        const appsRes = await adminService.getTaskApplicants(selectedTaskForApplicants.task_id);
        if (appsRes?.data) setTaskApplicants(appsRes.data);
        const tasksRes = await adminService.getTasks();
        if (tasksRes?.data) setTasksList(tasksRes.data);
      }
    } catch (err) {
      console.error('Error completing assignment:', err);
      const errData = err?.data || err?.response?.data || {};
      showToast(errData.error || err.message || 'Failed to complete assignment.');
    } finally {
      setIsActionProcessing(false);
    }
  };

  const handleCancelAssignment = async (e) => {
    if (e) e.preventDefault();
    const { applicationId, assignmentId, notes } = assignmentActionForm;
    if (!applicationId && !assignmentId) return;

    const reasonText = notes.trim() || 'Authorised reassignment by Workforce Officer';
    setIsActionProcessing(true);
    try {
      const res = assignmentId
        ? await adminService.cancelTaskAssignment(assignmentId, reasonText)
        : await adminService.unassignTaskApplication(applicationId, reasonText);
      if (res?.success) {
        showToast('Assignment cancelled. Position reopened.');
        setAssignmentActionForm({ type: null, applicationId: null, assignmentId: null, notes: '' });
        if (res?.data?.task_status) {
          setSelectedTaskForApplicants(prev =>
            prev
              ? {
                  ...prev,
                  status: res.data.task_status,
                  assigned_count: res.data.assigned_count,
                  remaining_positions: res.data.remaining_positions,
                }
              : prev
          );
        }
        const appsRes = await adminService.getTaskApplicants(selectedTaskForApplicants.task_id);
        if (appsRes?.data) setTaskApplicants(appsRes.data);
        const tasksRes = await adminService.getTasks();
        if (tasksRes?.data) setTasksList(tasksRes.data);
      }
    } catch (err) {
      console.error('Error cancelling assignment:', err);
      const errData = err?.data || err?.response?.data || {};
      showToast(errData.error || err.message || 'Failed to cancel assignment.');
    } finally {
      setIsActionProcessing(false);
    }
  };

  const handleUpdateApplicationStatus = async (applicationId, newStatus) => {
    setIsActionProcessing(true);
    try {
      const res = await adminService.updateApplicationStatus(applicationId, newStatus);
      if (res?.success) {
        showToast(`Application marked as ${newStatus}.`);
        const appsRes = await adminService.getTaskApplicants(selectedTaskForApplicants.task_id);
        if (appsRes?.data) setTaskApplicants(appsRes.data);
      }
    } catch (err) {
      console.error('Error updating status:', err);
      showToast(err?.response?.data?.error || err.message || 'Failed to update status.');
    } finally {
      setIsActionProcessing(false);
    }
  };

  const openScheduleLiveCheck = (app) => {
    const existingDt = app.live_check_scheduled_at
      ? String(app.live_check_scheduled_at).replace(' ', 'T').slice(0, 16)
      : '';
    setLiveCheckForm({
      applicationId: app.application_id,
      scheduledAt: existingDt,
      meetingUrl: app.live_check_meeting_url || '',
      notes: app.live_check_notes || '',
    });
  };

  const handleScheduleLiveCheck = async (e) => {
    e.preventDefault();
    if (!liveCheckForm.applicationId) return;
    setIsActionProcessing(true);
    try {
      const res = await adminService.scheduleLiveCheck(liveCheckForm.applicationId, {
        scheduled_at: liveCheckForm.scheduledAt,
        meeting_url: liveCheckForm.meetingUrl,
        notes: liveCheckForm.notes,
      });
      if (res?.success) {
        showToast('Optional live verification scheduled for applicant.');
        setLiveCheckForm({ applicationId: null, scheduledAt: '', meetingUrl: '', notes: '' });
        const appsRes = await adminService.getTaskApplicants(selectedTaskForApplicants.task_id);
        if (appsRes?.data) setTaskApplicants(appsRes.data);
      }
    } catch (err) {
      console.error('Error scheduling live check:', err);
      showToast(err?.response?.data?.error || err.message || 'Failed to schedule live verification.');
    } finally {
      setIsActionProcessing(false);
    }
  };

  const handleCompleteLiveCheck = async (applicationId, outcome) => {
    setIsActionProcessing(true);
    try {
      const notes = liveCheckOutcomeNotes[applicationId] || undefined;
      const res = await adminService.completeLiveCheck(applicationId, { outcome, notes });
      if (res?.success) {
        showToast(
          outcome === 'PASSED'
            ? 'Live verification passed. Applicant is ready for assignment.'
            : 'Live verification failed. Application marked as Rejected.'
        );
        const appsRes = await adminService.getTaskApplicants(selectedTaskForApplicants.task_id);
        if (appsRes?.data) setTaskApplicants(appsRes.data);
      }
    } catch (err) {
      console.error('Error completing live check:', err);
      showToast(err?.response?.data?.error || err.message || 'Failed to record live check outcome.');
    } finally {
      setIsActionProcessing(false);
    }
  };

  // Review Detail Modal Handler
  const openReviewDetailModal = async (review) => {
    setSelectedReview(review);
    setReviewActionComment('');
    setIsReviewModalOpen(true);
    setIsLoadingReviewDetail(true);
    try {
      const res = await adminService.getReviewDetail(review.evaluation_id);
      if (res?.data) setReviewDetail(res.data);
    } catch {
      setReviewDetail(review);
    } finally {
      setIsLoadingReviewDetail(false);
    }
  };

  const handleReviewDecisionSubmit = async (decision) => {
    if (!selectedReview?.evaluation_id) return;
    setIsSubmittingReviewDecision(true);
    try {
      const res = await adminService.submitReviewAction(
        selectedReview.evaluation_id,
        decision,
        reviewActionComment
      );
      showToast(res?.message || `Review decision '${decision}' successfully recorded.`);
      setIsReviewModalOpen(false);
      setReviewActionComment('');
      // Refresh reviews list
      const revsRes = await adminService.getReviews();
      if (revsRes?.data) setReviewsList(revsRes.data);
    } catch (err) {
      showToast(err?.response?.data?.error || err.message || 'Failed to submit review decision.', 'error');
    } finally {
      setIsSubmittingReviewDecision(false);
    }
  };

  // =====================================================================
  // FILTERED DATA
  // =====================================================================
  const filteredAgents = useMemo(() => {
    return agentsList.filter(agent => {
      const matchesSearch = 
        !agentSearch ||
        agent.full_name?.toLowerCase().includes(agentSearch.toLowerCase()) ||
        agent.email?.toLowerCase().includes(agentSearch.toLowerCase()) ||
        agent.phone?.includes(agentSearch);

      const matchesStatus = 
        agentStatusFilter === 'ALL' || agent.status === agentStatusFilter;

      const matchesComp =
        agentCompFilter === 'ALL' ||
        (agentCompFilter === 'AVAILABLE'
          ? Number(agent.active_assignments_count || 0) === 0
          : agentCompFilter === 'ASSIGNED'
          ? Number(agent.active_assignments_count || 0) > 0
          : agentCompFilter === 'HAS_PAST_TASKS'
          ? Number(agent.past_tasks_count || 0) > 0
          : true);

      return matchesSearch && matchesStatus && matchesComp;
    });
  }, [agentsList, agentSearch, agentStatusFilter, agentCompFilter]);

  const filteredTasks = useMemo(() => {
    return tasksList.filter(task => {
      const matchesSearch = 
        !taskSearch ||
        task.task_name?.toLowerCase().includes(taskSearch.toLowerCase()) ||
        task.description?.toLowerCase().includes(taskSearch.toLowerCase());

      const matchesCat = 
        taskCategoryFilter === 'ALL' || String(task.category_id) === String(taskCategoryFilter);

      const matchesStatus = 
        taskStatusFilter === 'ALL' || task.status === taskStatusFilter;

      return matchesSearch && matchesCat && matchesStatus;
    });
  }, [tasksList, taskSearch, taskCategoryFilter, taskStatusFilter]);

  const filteredAssessments = useMemo(() => {
    return assessmentsList.filter(item => {
      const matchesSearch = 
        !assessmentSearch ||
        item.agent_name?.toLowerCase().includes(assessmentSearch.toLowerCase()) ||
        item.agent_email?.toLowerCase().includes(assessmentSearch.toLowerCase()) ||
        item.exam_name?.toLowerCase().includes(assessmentSearch.toLowerCase()) ||
        item.category_name?.toLowerCase().includes(assessmentSearch.toLowerCase());

      const matchesResult = 
        assessmentResultFilter === 'ALL' ||
        (assessmentResultFilter === 'PASSED' ? (item.passed === 1 || item.passed === true) : (!item.passed || item.passed === 0));

      const matchesComp = 
        assessmentCompFilter === 'ALL' ||
        (assessmentCompFilter === 'ELIGIBLE' ? ['ELIGIBLE', 'COMPETENT', 'ADVANCED', 'Eligible', 'Competent', 'Advanced'].includes(item.predicted_competency) :
         assessmentCompFilter === 'NOT_ELIGIBLE' ? ['NOT_ELIGIBLE', 'NEEDS_IMPROVEMENT', 'BASIC', 'Not Eligible', 'Needs Improvement', 'Ineligible'].includes(item.predicted_competency) :
         item.predicted_competency === assessmentCompFilter);

      return matchesSearch && matchesResult && matchesComp;
    });
  }, [assessmentsList, assessmentSearch, assessmentResultFilter, assessmentCompFilter]);

  const filteredReviews = useMemo(() => {
    return reviewsList.filter(rev => {
      const matchesRevStatus = 
        reviewStatusFilter === 'ALL' || rev.review_status === reviewStatusFilter;

      const matchesEligStatus = 
        reviewEligibilityFilter === 'ALL' || rev.eligibility_status === reviewEligibilityFilter;

      return matchesRevStatus && matchesEligStatus;
    });
  }, [reviewsList, reviewStatusFilter, reviewEligibilityFilter]);

  return (
    <div className="min-h-screen bg-[#070b14] text-[#e8ebf7] flex flex-col font-sans relative selection:bg-[#5a69f0]/40 selection:text-white">
      {/* Ambient background glows */}
      <div className="fixed top-0 left-1/4 w-96 h-96 bg-blue-600/10 rounded-full blur-3xl pointer-events-none -z-10" />
      <div className="fixed bottom-10 right-10 w-96 h-96 bg-indigo-600/10 rounded-full blur-3xl pointer-events-none -z-10" />

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-20 right-6 z-50 bg-[#0d1428] text-white px-4 py-3 rounded-xl shadow-2xl border border-[#2b3a67] flex items-center gap-3 text-xs sm:text-sm animate-in slide-in-from-top-4 duration-300">
          <Sparkles className="w-4 h-4 text-indigo-400 shrink-0" />
          <span>{toastMessage}</span>
          <button 
            type="button"
            onClick={() => setToastMessage(null)}
            className="text-slate-400 hover:text-white ml-2 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top Navbar */}
      <header className="bg-[#080d1a]/95 border-b border-[#1b2542] px-4 sm:px-8 h-16 flex items-center justify-between sticky top-0 z-40 backdrop-blur-md">
        {/* Brand Logo & Portal Badge */}
        <div className="flex items-center gap-3 select-none">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#4b5bd8] to-[#6f7dff] flex items-center justify-center p-2 shadow-lg shadow-indigo-500/25 shrink-0 text-white">
            <svg viewBox="0 0 28 28" fill="none" className="w-full h-full text-white">
              <path d="M6 8V18C6 20.2091 7.79086 22 10 22H20" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
              <path d="M10 17L15 13L21 16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="10" cy="17" r="2.2" fill="currentColor" />
              <circle cx="15" cy="13" r="2.2" fill="currentColor" />
              <circle cx="21" cy="16" r="2.2" fill="currentColor" />
            </svg>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="font-sora text-lg sm:text-xl font-bold text-white tracking-tight leading-none">
              VerifyMesh
            </span>
            <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-indigo-950/80 text-indigo-300 border border-indigo-500/30 uppercase tracking-wider">
              Workforce Portal
            </span>
          </div>
        </div>

        {/* User Info & Actions */}
        <div className="flex items-center gap-3 sm:gap-4">
          {['Platform Administrator', 'PLATFORM_ADMIN', 'Administrator', 'ADMIN'].includes(user?.role) && (
            <Link
              to="/platform-admin/dashboard"
              className="hidden md:flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-purple-950/70 hover:bg-purple-900/80 text-purple-200 border border-purple-500/40 transition-colors"
              title="Open Platform Administrator Console"
            >
              <Shield className="w-3.5 h-3.5 text-purple-400" />
              <span>Platform Admin Console</span>
            </Link>
          )}

          <button
            type="button"
            onClick={fetchData}
            className={`p-2 text-slate-400 hover:text-white hover:bg-[#151f38] rounded-xl transition-colors cursor-pointer ${isLoading ? 'animate-spin text-indigo-400' : ''}`}
            title="Refresh Portal Data"
            aria-label="Refresh Data"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          {/* User Profile Pill & Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
              className="flex items-center gap-2.5 p-1 sm:px-2 rounded-xl hover:bg-[#151f38] transition-colors cursor-pointer select-none"
            >
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 text-white font-bold text-xs flex items-center justify-center shadow-xs">
                {officerInitials}
              </div>
              <div className="text-left hidden sm:block">
                <p className="text-xs font-semibold text-white leading-tight">
                  {officerFullName}
                </p>
                <p className="text-[10px] text-slate-400 leading-tight">
                  Workforce Officer
                </p>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {isUserMenuOpen && (
              <div className="absolute right-0 mt-2 w-56 bg-[#0d1428] rounded-xl shadow-2xl border border-[#2b3a67] py-1.5 z-50 animate-in fade-in zoom-in-95 duration-150 text-xs">
                <div className="px-3.5 py-2 border-b border-[#1e2a4a]">
                  <p className="text-xs font-semibold text-white">{officerFullName}</p>
                  <p className="text-[10px] text-slate-400">{user?.email || 'officer@verifymesh.io'}</p>
                  <span className="inline-block mt-1 text-[9px] font-semibold px-1.5 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-500/20">
                    Workforce Operations Console
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsUserMenuOpen(false);
                    setIsMySessionsOpen(true);
                  }}
                  className="w-full text-left px-3.5 py-2 font-medium text-slate-300 hover:bg-[#15203d] hover:text-white flex items-center gap-2 cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  Security &amp; Sessions
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsUserMenuOpen(false);
                    fetchData();
                  }}
                  className="w-full text-left px-3.5 py-2 font-medium text-slate-300 hover:bg-[#15203d] hover:text-white flex items-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-indigo-400" />
                  Refresh Data
                </button>
                <div className="border-t border-[#1e2a4a] my-1" />
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full text-left px-3.5 py-2 font-medium text-rose-400 hover:bg-rose-950/40 flex items-center gap-2 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Container with Sidebar + Content */}
      <div className="flex-1 flex max-w-[1600px] w-full mx-auto relative">
        {/* Left Collapsible Sidebar */}
        <aside 
          className={`bg-[#080d1a] border-r border-[#1b2542] flex flex-col justify-between p-3.5 shrink-0 transition-all duration-300 ease-in-out relative ${
            isSidebarCollapsed ? 'w-20' : 'w-56 lg:w-60'
          }`}
        >
          {/* Top Navigation Links */}
          <div className="space-y-1.5">
            {/* Collapse / Expand Toggle Button */}
            <div className={`flex items-center pb-2 ${isSidebarCollapsed ? 'justify-center' : 'justify-end'}`}>
              <button
                type="button"
                onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
                className="w-6 h-6 rounded-full bg-[#12192e] border border-[#2b3a67] text-slate-300 hover:text-white flex items-center justify-center transition-all shadow-md hover:scale-105 cursor-pointer"
                title={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              >
                {isSidebarCollapsed ? (
                  <ChevronRight className="w-3.5 h-3.5" />
                ) : (
                  <ChevronLeft className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            {/* Navigation Tabs */}
            {[
              { id: 'overview', label: 'Overview', icon: LayoutGrid, count: null },
              { id: 'agents', label: 'Agents', icon: Users, count: agentsList.length },
              { id: 'tasks', label: 'Tasks', icon: Briefcase, count: tasksList.length },
              { id: 'assignments', label: 'Assignments', icon: CheckCircle2, count: activeAssignmentsCount },
              { id: 'verifications', label: 'Verifications', icon: Award, count: pendingVerificationsCount, isAmber: true }
            ].map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectTab(item.id)}
                  title={isSidebarCollapsed ? item.label : undefined}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    isActive
                      ? 'bg-gradient-to-r from-[#2942d9] via-[#465deb] to-[#6074f7] shadow-[0_0_20px_rgba(70,93,235,0.45)] text-white'
                      : 'text-slate-400 hover:text-white hover:bg-[#121a30]'
                  } ${isSidebarCollapsed ? 'justify-center' : ''}`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                  {!isSidebarCollapsed && (
                    <>
                      <span className="truncate">{item.label}</span>
                      {item.count !== null && item.count !== undefined && item.count > 0 && (
                        <span className={`ml-auto text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                          item.isAmber
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                            : isActive
                              ? 'bg-white/20 text-white'
                              : 'bg-[#151f38] text-slate-300 border border-[#2b3a67]'
                        }`}>
                          {item.count}
                        </span>
                      )}
                    </>
                  )}
                </button>
              );
            })}
          </div>

          {/* Bottom Sidebar Items */}
          <div className="space-y-2 pt-4 border-t border-[#1b2542]">
            {!isSidebarCollapsed && (
              <div className="px-2 py-1.5 rounded-lg bg-[#0d1428] border border-[#1b2542] text-[10px] text-slate-400">
                <div className="flex items-center gap-1.5 text-emerald-400 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block animate-pulse" />
                  <span>Workforce Gateway</span>
                </div>
                <p className="text-[9px] text-slate-500 mt-0.5">Operational mode active</p>
              </div>
            )}
            <button
              type="button"
              onClick={() => fetchData()}
              title={isSidebarCollapsed ? 'Refresh Data' : undefined}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-white hover:bg-[#121a30] transition-colors cursor-pointer ${isSidebarCollapsed ? 'justify-center' : ''}`}
            >
              <RotateCcw className="w-3.5 h-3.5 text-slate-400" />
              {!isSidebarCollapsed && <span>Refresh Data</span>}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              title={isSidebarCollapsed ? 'Sign Out' : undefined}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-rose-400 hover:bg-rose-950/20 transition-colors cursor-pointer ${isSidebarCollapsed ? 'justify-center' : ''}`}
            >
              <LogOut className="w-3.5 h-3.5" />
              {!isSidebarCollapsed && <span>Sign Out</span>}
            </button>
          </div>
        </aside>

        {/* Main Content Area */}
        <main className="flex-1 p-5 sm:p-6 lg:p-8 space-y-6 overflow-y-auto max-w-[1600px] w-full">
          {error && (
            <Alert type="error" message={error} onClose={() => setError(null)} />
          )}

          {isLoading ? (
            <div className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-12 text-center shadow-xl">
              <div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
              <p className="text-sm font-semibold text-white">Loading Workforce Officer Console...</p>
              <p className="text-xs text-slate-400 mt-1">Synchronizing active agent records, verification pipelines, and candidate queues</p>
            </div>
          ) : (
            <>
              {/* ========================================================= */}
              {/* TAB 1: WORKFORCE OPERATIONS OVERVIEW */}
              {/* ========================================================= */}
              {activeTab === 'overview' && (
                <div className="space-y-6">
                  {/* Welcome Operations Header Banner */}
                  <div className="bg-[#0b1020] rounded-2xl p-6 border border-[#1b2542] shadow-xl relative overflow-hidden flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="absolute -right-10 -top-10 w-60 h-60 bg-indigo-500/10 rounded-full blur-2xl pointer-events-none" />
                    <div className="relative z-10">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-bold text-indigo-400 tracking-wider uppercase font-sora">
                          Workforce Operations Console
                        </span>
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block animate-pulse" />
                      </div>
                      <h1 className="text-xl sm:text-2xl font-bold font-sora text-white mt-1 tracking-tight">
                        Welcome back, {officerFirstName}
                      </h1>
                      <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-2xl leading-relaxed">
                        Operational management for agent credential verification, eligibility determinations, and task workforce allocation.
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5 relative z-10 shrink-0">
                      <button 
                        type="button" 
                        onClick={fetchData} 
                        className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#12192e] border border-[#2b3a67] text-slate-300 hover:text-white hover:border-[#3b4e87] transition-all flex items-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Refresh
                      </button>
                      <button 
                        type="button" 
                        onClick={openCreateTaskModal} 
                        className="px-4 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-[#2942d9] to-[#5a69f0] hover:from-[#354ee0] hover:to-[#6b7aff] text-white shadow-lg shadow-indigo-500/25 transition-all flex items-center gap-1.5 cursor-pointer"
                      >
                        + Create Task
                      </button>
                    </div>
                  </div>

                  {/* 6 High-Contrast Operational KPI Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
                    {/* KPI 1: Total Registered Agents */}
                    <div className="bg-[#0b1020] rounded-2xl p-4 sm:p-5 border border-[#1b2542] shadow-lg hover:border-[#2b3a67] transition-all flex flex-col justify-between">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Agents</span>
                        <div className="w-7 h-7 rounded-lg bg-indigo-950/70 text-indigo-400 border border-indigo-500/30 flex items-center justify-center">
                          <Users className="w-3.5 h-3.5" />
                        </div>
                      </div>
                      <div className="my-2">
                        <p className="text-2xl font-bold font-sora text-white">{totalAgents}</p>
                      </div>
                      <p className="text-[11px] text-emerald-400 font-medium">
                        {activeAgents} active ({agentUtilizationRate}% pool)
                      </p>
                    </div>

                    {/* KPI 2: Active Talent */}
                    <div className="bg-[#0b1020] rounded-2xl p-4 sm:p-5 border border-[#1b2542] shadow-lg hover:border-[#2b3a67] transition-all flex flex-col justify-between">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Active Talent</span>
                        <div className="w-7 h-7 rounded-lg bg-emerald-950/70 text-emerald-400 border border-emerald-500/30 flex items-center justify-center">
                          <UserCheck className="w-3.5 h-3.5" />
                        </div>
                      </div>
                      <div className="my-2">
                        <p className="text-2xl font-bold font-sora text-white">{activeAgents}</p>
                      </div>
                      <p className="text-[11px] text-slate-400 font-medium">
                        Ready for allocation
                      </p>
                    </div>

                    {/* KPI 3: Pending Verifications */}
                    <div className="bg-[#0b1020] rounded-2xl p-4 sm:p-5 border border-[#1b2542] shadow-lg hover:border-[#2b3a67] transition-all flex flex-col justify-between">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Verifications</span>
                        <div className="w-7 h-7 rounded-lg bg-amber-950/70 text-amber-400 border border-amber-500/30 flex items-center justify-center">
                          <Award className="w-3.5 h-3.5" />
                        </div>
                      </div>
                      <div className="my-2 flex items-baseline justify-between">
                        <p className="text-2xl font-bold font-sora text-white">{pendingVerificationsCount}</p>
                        {pendingVerificationsCount > 0 && (
                          <button
                            type="button"
                            onClick={() => selectTab('verifications')}
                            className="text-[10px] font-semibold text-amber-400 hover:text-amber-300 underline cursor-pointer"
                          >
                            Review &rarr;
                          </button>
                        )}
                      </div>
                      <p className="text-[11px] text-amber-400 font-medium truncate">
                        {pendingCertsCount} certs &bull; {pendingExpsCount} exp
                      </p>
                    </div>

                    {/* KPI 4: Active Tasks */}
                    <div className="bg-[#0b1020] rounded-2xl p-4 sm:p-5 border border-[#1b2542] shadow-lg hover:border-[#2b3a67] transition-all flex flex-col justify-between">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Active Tasks</span>
                        <div className="w-7 h-7 rounded-lg bg-indigo-950/70 text-indigo-400 border border-indigo-500/30 flex items-center justify-center">
                          <Briefcase className="w-3.5 h-3.5" />
                        </div>
                      </div>
                      <div className="my-2 flex items-baseline justify-between">
                        <p className="text-2xl font-bold font-sora text-white">{activeTasks}</p>
                        <button
                          type="button"
                          onClick={() => selectTab('tasks')}
                          className="text-[10px] font-semibold text-indigo-400 hover:text-indigo-300 underline cursor-pointer"
                        >
                          Manage &rarr;
                        </button>
                      </div>
                      <p className="text-[11px] text-indigo-300 font-medium">
                        of {totalTasks} total tasks
                      </p>
                    </div>

                    {/* KPI 5: Active Assignments */}
                    <div className="bg-[#0b1020] rounded-2xl p-4 sm:p-5 border border-[#1b2542] shadow-lg hover:border-[#2b3a67] transition-all flex flex-col justify-between">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Active Assignments</span>
                        <div className="w-7 h-7 rounded-lg bg-emerald-950/70 text-emerald-400 border border-emerald-500/30 flex items-center justify-center">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        </div>
                      </div>
                      <div className="my-2 flex items-baseline justify-between">
                        <p className="text-2xl font-bold font-sora text-white">{activeAssignmentsCount}</p>
                        <button
                          type="button"
                          onClick={() => selectTab('assignments')}
                          className="text-[10px] font-semibold text-indigo-400 hover:text-indigo-300 underline cursor-pointer"
                        >
                          Manage &rarr;
                        </button>
                      </div>
                      <p className="text-[11px] text-emerald-300 font-medium">
                        {completedAssignmentsCount} completed
                      </p>
                    </div>

                    {/* KPI 6: Assessment Pass Rate */}
                    <div className="bg-[#0b1020] rounded-2xl p-4 sm:p-5 border border-[#1b2542] shadow-lg hover:border-[#2b3a67] transition-all flex flex-col justify-between">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Evaluation Pass</span>
                        <div className="w-7 h-7 rounded-lg bg-teal-950/70 text-teal-400 border border-teal-500/30 flex items-center justify-center">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        </div>
                      </div>
                      <div className="my-2">
                        <p className="text-2xl font-bold font-sora text-white">{passRate}%</p>
                      </div>
                      <p className="text-[11px] text-teal-300 font-medium">
                        {passedAssessments} of {totalAssessments} passed
                      </p>
                    </div>
                  </div>

                  {/* Operations Attention Queue / Action Required Section */}
                  <div className="bg-[#0b1020] rounded-2xl p-6 border border-[#1b2542] shadow-xl">
                    <div className="flex items-center justify-between pb-4 border-b border-[#1b2542]">
                      <div className="flex items-center gap-2.5">
                        <div className="w-7 h-7 rounded-lg bg-amber-950/70 text-amber-400 border border-amber-500/30 flex items-center justify-center">
                          <AlertCircle className="w-4 h-4" />
                        </div>
                        <div>
                          <h2 className="text-base font-bold font-sora text-white">Operational Attention Queue</h2>
                          <p className="text-xs text-slate-400 mt-0.5">
                            Critical pending credential validations and candidate evaluations requiring workforce officer action
                          </p>
                        </div>
                      </div>
                      <span className="text-xs text-slate-400 bg-[#12192e] px-2.5 py-1 rounded-lg border border-[#2b3a67]">
                        {pendingVerificationsCount + activeAssignmentsCount} Operational Items
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-5">
                      {/* Queue Card 1: Pending Certifications */}
                      <div className="bg-[#0e162e] rounded-xl p-4 border border-[#202e52] flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-200">Certification Approvals</span>
                            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                              pendingCertsCount > 0 
                                ? 'bg-amber-950/70 text-amber-300 border border-amber-500/40' 
                                : 'bg-emerald-950/70 text-emerald-300 border border-emerald-500/40'
                            }`}>
                              {pendingCertsCount > 0 ? `${pendingCertsCount} Pending` : 'All Verified'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                            Agent-submitted professional credentials and licenses requiring official verification.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => selectTab('verifications')}
                          className="mt-4 w-full py-2 px-3 rounded-lg text-xs font-semibold bg-[#15203d] text-indigo-300 hover:text-white hover:bg-indigo-900/40 border border-[#2b3a67] transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <span>Open Certifications Queue</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Queue Card 2: Pending Work Experience */}
                      <div className="bg-[#0e162e] rounded-xl p-4 border border-[#202e52] flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-200">Work Experience Tenures</span>
                            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                              pendingExpsCount > 0 
                                ? 'bg-amber-950/70 text-amber-300 border border-amber-500/40' 
                                : 'bg-emerald-950/70 text-emerald-300 border border-emerald-500/40'
                            }`}>
                              {pendingExpsCount > 0 ? `${pendingExpsCount} Pending` : 'All Verified'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                            Employment records, supervisor responses, and tenure claims awaiting sign-off.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => selectTab('verifications')}
                          className="mt-4 w-full py-2 px-3 rounded-lg text-xs font-semibold bg-[#15203d] text-indigo-300 hover:text-white hover:bg-indigo-900/40 border border-[#2b3a67] transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <span>Open Experience Queue</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Queue Card 3: Active Task Assignments */}
                      <div className="bg-[#0e162e] rounded-xl p-4 border border-[#202e52] flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-200">Active Assignments</span>
                            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                              activeAssignmentsCount > 0 
                                ? 'bg-emerald-950/70 text-emerald-300 border border-emerald-500/40' 
                                : 'bg-slate-900 text-slate-300 border border-slate-700'
                            }`}>
                              {activeAssignmentsCount} Active
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                            Confirmed agents currently delivering assigned tasks. Complete &amp; rate work or cancel slots here.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => selectTab('assignments')}
                          className="mt-4 w-full py-2 px-3 rounded-lg text-xs font-semibold bg-[#15203d] text-indigo-300 hover:text-white hover:bg-indigo-900/40 border border-[#2b3a67] transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <span>Open Assignments</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Visual Operational Pipelines */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* Pipeline Card 1: Application Lifecycle Posture */}
                    <div className="bg-[#0b1020] rounded-2xl p-5 border border-[#1b2542] shadow-xl">
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                          <Briefcase className="w-4 h-4 text-indigo-400" />
                          <h3 className="text-sm font-bold font-sora text-white">Application Pipeline Posture</h3>
                        </div>
                        <span className="text-[11px] text-slate-400 font-medium">
                          {totalPipelineApps} Total Applications
                        </span>
                      </div>

                      {/* Multi-segment Progress Bar */}
                      <div className="w-full h-3 rounded-full bg-[#12192e] overflow-hidden flex border border-[#1e2a4a]">
                        <div 
                          className="bg-indigo-500 transition-all duration-500" 
                          style={{ width: `${(appsUnderReview / totalPipelineApps) * 100}%` }}
                          title={`Under Review: ${appsUnderReview}`}
                        />
                        <div 
                          className="bg-cyan-500 transition-all duration-500" 
                          style={{ width: `${(appsShortlisted / totalPipelineApps) * 100}%` }}
                          title={`Shortlisted: ${appsShortlisted}`}
                        />
                        <div 
                          className="bg-emerald-500 transition-all duration-500" 
                          style={{ width: `${(appsAssigned / totalPipelineApps) * 100}%` }}
                          title={`Assigned: ${appsAssigned}`}
                        />
                        <div 
                          className="bg-rose-500 transition-all duration-500" 
                          style={{ width: `${(appsRejected / totalPipelineApps) * 100}%` }}
                          title={`Rejected: ${appsRejected}`}
                        />
                      </div>

                      {/* Legend */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3.5 text-xs">
                        <div className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-indigo-500 shrink-0" />
                          <span className="text-slate-400">Under Review:</span>
                          <span className="font-bold text-white">{appsUnderReview}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-cyan-500 shrink-0" />
                          <span className="text-slate-400">Shortlisted:</span>
                          <span className="font-bold text-white">{appsShortlisted}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                          <span className="text-slate-400">Assigned:</span>
                          <span className="font-bold text-white">{appsAssigned}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                          <span className="text-slate-400">Rejected:</span>
                          <span className="font-bold text-white">{appsRejected}</span>
                        </div>
                      </div>
                    </div>

                    {/* Pipeline Card 2: Talent Readiness Posture */}
                    <div className="bg-[#0b1020] rounded-2xl p-5 border border-[#1b2542] shadow-xl">
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                          <Users className="w-4 h-4 text-emerald-400" />
                          <h3 className="text-sm font-bold font-sora text-white">Talent Pool Readiness</h3>
                        </div>
                        <span className="text-[11px] text-slate-400 font-medium">
                          {totalAgents} Registered
                        </span>
                      </div>

                      {/* Multi-segment Progress Bar */}
                      <div className="w-full h-3 rounded-full bg-[#12192e] overflow-hidden flex border border-[#1e2a4a]">
                        <div 
                          className="bg-emerald-500 transition-all duration-500" 
                          style={{ width: `${totalAgents > 0 ? (activeAgents / totalAgents) * 100 : 0}%` }}
                          title={`Active Talent: ${activeAgents}`}
                        />
                        <div 
                          className="bg-amber-500 transition-all duration-500" 
                          style={{ width: `${totalAgents > 0 ? (Math.max(0, totalAgents - activeAgents) / totalAgents) * 100 : 0}%` }}
                          title={`In Review / Inactive: ${Math.max(0, totalAgents - activeAgents)}`}
                        />
                      </div>

                      {/* Legend */}
                      <div className="grid grid-cols-2 gap-2 mt-3.5 text-xs">
                        <div className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                          <span className="text-slate-400">Active Talent:</span>
                          <span className="font-bold text-white">{activeAgents} ({agentUtilizationRate}%)</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                          <span className="text-slate-400">Onboarding / In Review:</span>
                          <span className="font-bold text-white">{Math.max(0, totalAgents - activeAgents)}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Actionable Operational Queues: Pending Verifications & Reviews */}
                  <div className="bg-[#0b1020] rounded-2xl p-6 border border-[#1b2542] shadow-xl">
                    <div className="flex items-center justify-between pb-4 border-b border-[#1b2542]">
                      <div>
                        <h2 className="text-base font-bold font-sora text-white">Workforce Action Queues</h2>
                        <p className="text-xs text-slate-400 mt-0.5">Pending candidate verifications and task eligibility evaluations requiring officer attention</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => selectTab('verifications')}
                          className="text-xs font-semibold text-amber-400 hover:text-amber-300 hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          Verifications ({pendingVerificationsCount}) &rarr;
                        </button>
                        <span className="text-slate-600">&bull;</span>
                        <button
                          type="button"
                          onClick={() => selectTab('assignments')}
                          className="text-xs font-semibold text-emerald-400 hover:text-emerald-300 hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          Assignments ({activeAssignmentsCount}) &rarr;
                        </button>
                      </div>
                    </div>

                    <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Sub-Queue 1: Pending Certifications & Experiences */}
                      <div className="p-4 rounded-xl bg-[#0e1528] border border-[#1b2542] flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between mb-3">
                            <span className="text-xs font-bold text-slate-200 flex items-center gap-2">
                              <Award className="w-4 h-4 text-amber-400" />
                              Pending Credential & Experience Verifications
                            </span>
                            <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-amber-950/70 text-amber-300 border border-amber-500/40">
                              {pendingVerificationsCount}
                            </span>
                          </div>

                          {pendingVerificationsCount > 0 ? (
                            <div className="space-y-2 text-xs">
                              {verificationsData?.certifications?.slice(0, 3).map((c) => (
                                <div key={`c-${c.agent_cert_id}`} className="p-2.5 rounded-lg bg-[#080d1a] border border-[#1b2542] flex items-center justify-between">
                                  <div>
                                    <span className="font-semibold text-white">{c.certification_name}</span>
                                    <span className="block text-[11px] text-slate-400">{c.agent_name} &bull; {c.issuing_organization || 'Issuer'}</span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => selectTab('verifications')}
                                    className="text-[11px] font-semibold text-amber-400 hover:text-amber-300 underline cursor-pointer"
                                  >
                                    Review &rarr;
                                  </button>
                                </div>
                              ))}
                              {verificationsData?.experiences?.slice(0, 3).map((e) => (
                                <div key={`e-${e.experience_id}`} className="p-2.5 rounded-lg bg-[#080d1a] border border-[#1b2542] flex items-center justify-between">
                                  <div>
                                    <span className="font-semibold text-white">{e.job_title}</span>
                                    <span className="block text-[11px] text-slate-400">{e.agent_name} &bull; {e.company_name}</span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => selectTab('verifications')}
                                    className="text-[11px] font-semibold text-amber-400 hover:text-amber-300 underline cursor-pointer"
                                  >
                                    Review &rarr;
                                  </button>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="py-6 text-center">
                              <CheckCircle2 className="w-6 h-6 text-emerald-400 mx-auto mb-1.5" />
                              <p className="text-xs text-slate-400">All credentials and experience tenures are verified.</p>
                            </div>
                          )}
                        </div>

                        {pendingVerificationsCount > 0 && (
                          <button
                            type="button"
                            onClick={() => selectTab('verifications')}
                            className="mt-3 w-full py-1.5 px-3 rounded-lg text-xs font-semibold bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 border border-amber-500/30 transition-colors cursor-pointer"
                          >
                            Open Verifications Queue &rarr;
                          </button>
                        )}
                      </div>

                      {/* Sub-Queue 2: Active Task Assignments */}
                      <div className="p-4 rounded-xl bg-[#0e1528] border border-[#1b2542] flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between mb-3">
                            <span className="text-xs font-bold text-slate-200 flex items-center gap-2">
                              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                              Active Task Assignments
                            </span>
                            <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-950/70 text-emerald-300 border border-emerald-500/40">
                              {activeAssignmentsCount}
                            </span>
                          </div>

                          {activeAssignmentsCount > 0 ? (
                            <div className="space-y-2 text-xs">
                              {activeAssignmentsList.slice(0, 4).map((asg) => (
                                <div key={asg.assignment_id} className="p-2.5 rounded-lg bg-[#080d1a] border border-[#1b2542] flex items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <span className="font-semibold text-white truncate block">{asg.agent_name}</span>
                                    <span className="block text-[11px] text-slate-400 truncate">
                                      {asg.task_name} &bull; {asg.assignment_reference}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => selectTab('assignments')}
                                    className="text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 underline cursor-pointer shrink-0"
                                  >
                                    Manage &rarr;
                                  </button>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="py-6 text-center">
                              <CheckCircle2 className="w-6 h-6 text-slate-500 mx-auto mb-1.5" />
                              <p className="text-xs text-slate-400">No active assignments currently in progress.</p>
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => selectTab('assignments')}
                          className="mt-3 w-full py-1.5 px-3 rounded-lg text-xs font-semibold bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 border border-emerald-500/30 transition-colors cursor-pointer"
                        >
                          Open Assignments Tab &rarr;
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* ========================================================= */}
              {/* TAB 2: AGENT TALENT DIRECTORY */}
              {/* ========================================================= */}
              {activeTab === 'agents' && (
                <div className="space-y-6">
                  {/* Header Title & Summary Banner */}
                  <div className="bg-[#0b1020] rounded-2xl p-6 border border-[#1b2542] shadow-xl relative overflow-hidden flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="absolute -right-10 -top-10 w-60 h-60 bg-indigo-500/10 rounded-full blur-2xl pointer-events-none" />
                    <div className="relative z-10">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-bold text-indigo-400 tracking-wider uppercase font-sora">
                          Workforce Talent Management
                        </span>
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block animate-pulse" />
                      </div>
                      <h1 className="text-xl sm:text-2xl font-bold font-sora text-white mt-1 tracking-tight">
                        Agent Talent Directory
                      </h1>
                      <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-2xl leading-relaxed">
                        Inspect candidate profiles, verified work credentials, evaluation scores, and task readiness.
                      </p>
                    </div>
                    <div className="text-xs font-semibold text-slate-300 bg-[#12192e] px-3.5 py-2 rounded-xl border border-[#2b3a67] self-start sm:self-auto relative z-10">
                      Showing <strong className="text-indigo-400">{filteredAgents.length}</strong> of <strong className="text-white">{agentsList.length}</strong> agents
                    </div>
                  </div>

                  {/* Search and Filters Toolbar */}
                  <div className="bg-[#0b1020] rounded-2xl p-4 border border-[#1b2542] shadow-lg flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
                    <div className="flex-1 relative">
                      <input
                        type="text"
                        placeholder="Search agents by name, email, or phone..."
                        value={agentSearch}
                        onChange={(e) => setAgentSearch(e.target.value)}
                        className="w-full h-10 pl-9 pr-4 rounded-xl border border-[#1e2a4a] bg-[#0d1428] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500 transition-colors"
                      />
                      <svg className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                      </svg>
                      {agentSearch && (
                        <button
                          type="button"
                          onClick={() => setAgentSearch('')}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5">
                      <select
                        value={agentCompFilter}
                        onChange={(e) => setAgentCompFilter(e.target.value)}
                        className="h-10 px-3 rounded-xl border border-[#1e2a4a] text-xs font-medium text-slate-300 bg-[#0d1428] focus:outline-none focus:border-indigo-500 cursor-pointer"
                      >
                        <option value="ALL">All Workload</option>
                        <option value="AVAILABLE">Available (0 active)</option>
                        <option value="ASSIGNED">Currently Assigned</option>
                        <option value="HAS_PAST_TASKS">Has Past Tasks</option>
                      </select>

                      <select
                        value={agentStatusFilter}
                        onChange={(e) => setAgentStatusFilter(e.target.value)}
                        className="h-10 px-3 rounded-xl border border-[#1e2a4a] text-xs font-medium text-slate-300 bg-[#0d1428] focus:outline-none focus:border-indigo-500 cursor-pointer"
                      >
                        <option value="ALL">All Statuses</option>
                        <option value="ACTIVE">Active</option>
                        <option value="INACTIVE">Inactive</option>
                        <option value="SUSPENDED">Suspended</option>
                      </select>

                      {(agentSearch || agentStatusFilter !== 'ALL' || agentCompFilter !== 'ALL') && (
                        <button
                          type="button"
                          onClick={() => {
                            setAgentSearch('');
                            setAgentStatusFilter('ALL');
                            setAgentCompFilter('ALL');
                          }}
                          className="h-10 px-3 rounded-xl border border-[#2b3a67] text-xs font-medium text-indigo-400 hover:text-indigo-300 bg-[#12192e] hover:bg-[#1a2542] transition-colors flex items-center gap-1.5 cursor-pointer shrink-0"
                          title="Reset Filters"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Reset</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Agents Table */}
                  <div className="bg-[#0b1020] rounded-2xl border border-[#1b2542] shadow-xl overflow-hidden">
                    {filteredAgents.length > 0 ? (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="bg-[#0d1428] border-b border-[#1b2542] text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                              <th className="py-3 px-4 font-semibold">Candidate Agent</th>
                              <th className="py-3 px-4 font-semibold">Contact &amp; Location</th>
                              <th className="py-3 px-4 font-semibold">Verified Credentials</th>
                              <th className="py-3 px-4 font-semibold">Topic Assessments</th>
                              <th className="py-3 px-4 font-semibold">Past Tasks &amp; Rating</th>
                              <th className="py-3 px-4 font-semibold">Status</th>
                              <th className="py-3 px-4 font-semibold text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#1b2542] text-slate-300">
                            {filteredAgents.map((ag) => {
                              const initials = ag.full_name
                                ? ag.full_name.split(' ').filter(Boolean).map(n => n[0]).join('').substring(0, 2).toUpperCase()
                                : 'AG';
                              const verifiedCerts = ag.verified_certifications_count || 0;
                              const verifiedExps = ag.verified_experiences_count || 0;
                              const passedTopics = Number(ag.passed_topics_count || 0);
                              const pastTasksCount = Number(ag.past_tasks_count || 0);
                              const activeCount = Number(ag.active_assignments_count || 0);

                              return (
                                <tr key={ag.agent_id} className="hover:bg-[#121a30] transition-colors">
                                  {/* Candidate Agent */}
                                  <td className="py-3.5 px-4 font-semibold text-white">
                                    <div className="flex items-center gap-3">
                                      <div className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-xs">
                                        {initials}
                                      </div>
                                      <div>
                                        <p className="font-semibold text-white leading-tight">{ag.full_name}</p>
                                        <p className="text-[11px] text-slate-400 font-normal mt-0.5">{ag.email}</p>
                                      </div>
                                    </div>
                                  </td>

                                  {/* Contact & Location */}
                                  <td className="py-3.5 px-4">
                                    <p className="text-xs text-slate-200">{ag.phone || 'No phone recorded'}</p>
                                    <p className="text-[11px] text-slate-400 truncate max-w-[200px] mt-0.5" title={ag.location || ag.education}>
                                      {ag.location || ag.education || 'Location not specified'}
                                    </p>
                                  </td>

                                  {/* Verified Credentials */}
                                  <td className="py-3.5 px-4">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-950/70 text-indigo-300 border border-indigo-500/30">
                                        {verifiedCerts} cert{verifiedCerts !== 1 ? 's' : ''}
                                      </span>
                                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-950/70 text-emerald-300 border border-emerald-500/30">
                                        {verifiedExps} exp
                                      </span>
                                    </div>
                                    <p className="text-[10px] text-slate-400 mt-1">
                                      {ag.experience_months || 0} months verified
                                    </p>
                                  </td>

                                  {/* Topic Assessments */}
                                  <td className="py-3.5 px-4">
                                    {passedTopics > 0 ? (
                                      <span className="text-xs font-semibold text-white">
                                        {passedTopics} passed
                                      </span>
                                    ) : (
                                      <span className="text-[11px] text-slate-500">None yet</span>
                                    )}
                                  </td>

                                  {/* Past Tasks & Rating */}
                                  <td className="py-3.5 px-4">
                                    {pastTasksCount > 0 ? (
                                      <div className="space-y-0.5">
                                        <span className="text-xs font-semibold text-white">
                                          {pastTasksCount} completed
                                          {ag.average_rating != null ? ` \u00b7 \u2605 ${Number(ag.average_rating).toFixed(1)}` : ''}
                                        </span>
                                      </div>
                                    ) : (
                                      <span className="text-[11px] text-slate-500">None yet</span>
                                    )}
                                    {activeCount > 0 && (
                                      <span className="block text-[10px] text-emerald-400 mt-0.5">
                                        {activeCount} active task{activeCount === 1 ? '' : 's'}
                                      </span>
                                    )}
                                  </td>

                                  {/* Status */}
                                  <td className="py-3.5 px-4">
                                    <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                      ag.status === 'ACTIVE'
                                        ? 'bg-emerald-950/60 text-emerald-300 border-emerald-500/40'
                                        : 'bg-slate-900/60 text-slate-400 border-slate-700/50'
                                    }`}>
                                      {ag.status || 'ACTIVE'}
                                    </span>
                                  </td>

                                  {/* Action */}
                                  <td className="py-3.5 px-4 text-right">
                                    <button 
                                      type="button"
                                      onClick={() => openAgentModal(ag)}
                                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#12192e] text-indigo-300 hover:text-white hover:bg-indigo-900/40 border border-[#2b3a67] transition-all cursor-pointer"
                                    >
                                      Inspect Profile &rarr;
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="py-12 text-center">
                        <Users className="w-9 h-9 text-slate-600 mx-auto mb-2.5" />
                        <p className="text-sm font-semibold text-slate-300">No agents found</p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {agentSearch || agentStatusFilter !== 'ALL' || agentCompFilter !== 'ALL'
                            ? 'No agents match your active search and filter criteria.'
                            : 'No agents are currently registered in the workforce database.'}
                        </p>
                        {(agentSearch || agentStatusFilter !== 'ALL' || agentCompFilter !== 'ALL') && (
                          <button
                            type="button"
                            onClick={() => {
                              setAgentSearch('');
                              setAgentStatusFilter('ALL');
                              setAgentCompFilter('ALL');
                            }}
                            className="mt-3.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#12192e] text-indigo-300 hover:text-white border border-[#2b3a67] inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Reset Filters</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ========================================================= */}
              {/* TAB 3: WORKFORCE TASK ALLOCATION CATALOG */}
              {/* ========================================================= */}
              {activeTab === 'tasks' && (
                <div className="space-y-6">
                  {/* Header Title & Actions Banner */}
                  <div className="bg-[#0b1020] rounded-2xl p-6 border border-[#1b2542] shadow-xl relative overflow-hidden flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="absolute -right-10 -top-10 w-60 h-60 bg-indigo-500/10 rounded-full blur-2xl pointer-events-none" />
                    <div className="relative z-10">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-bold text-indigo-400 tracking-wider uppercase font-sora">
                          Workforce Task Management
                        </span>
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block animate-pulse" />
                      </div>
                      <h1 className="text-xl sm:text-2xl font-bold font-sora text-white mt-1 tracking-tight">
                        Task Allocation Catalog
                      </h1>
                      <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-2xl leading-relaxed">
                        Configure allocation roles, assign minimum competency tiers, define automated qualification rules, and review candidate applicants.
                      </p>
                    </div>
                    <button 
                      type="button" 
                      onClick={openCreateTaskModal} 
                      className="px-4 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-[#2942d9] to-[#5a69f0] hover:from-[#354ee0] hover:to-[#6b7aff] text-white shadow-lg shadow-indigo-500/25 transition-all flex items-center gap-1.5 cursor-pointer self-start sm:self-auto shrink-0 relative z-10"
                    >
                      <span>+ Create Task</span>
                    </button>
                  </div>

                  {/* Search and Filters Toolbar */}
                  <div className="bg-[#0b1020] rounded-2xl p-4 border border-[#1b2542] shadow-lg flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
                    <div className="flex-1 relative">
                      <input
                        type="text"
                        placeholder="Search tasks by name or description..."
                        value={taskSearch}
                        onChange={(e) => setTaskSearch(e.target.value)}
                        className="w-full h-10 pl-9 pr-4 rounded-xl border border-[#1e2a4a] bg-[#0d1428] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500 transition-colors"
                      />
                      <svg className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                      </svg>
                      {taskSearch && (
                        <button
                          type="button"
                          onClick={() => setTaskSearch('')}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5">
                      <select
                        value={taskCategoryFilter}
                        onChange={(e) => setTaskCategoryFilter(e.target.value)}
                        className="h-10 px-3 rounded-xl border border-[#1e2a4a] text-xs font-medium text-slate-300 bg-[#0d1428] focus:outline-none focus:border-indigo-500 cursor-pointer"
                      >
                        <option value="ALL">All Categories</option>
                        {taskMetadata.categories.map((c) => (
                          <option key={c.category_id} value={c.category_id}>
                            {c.category_name}
                          </option>
                        ))}
                      </select>

                      <select
                        value={taskStatusFilter}
                        onChange={(e) => setTaskStatusFilter(e.target.value)}
                        className="h-10 px-3 rounded-xl border border-[#1e2a4a] text-xs font-medium text-slate-300 bg-[#0d1428] focus:outline-none focus:border-indigo-500 cursor-pointer"
                      >
                        <option value="ALL">All Statuses</option>
                        <option value="ACTIVE">Active Tasks</option>
                        <option value="IN_PROGRESS">In Progress</option>
                        <option value="DRAFT">Draft</option>
                        <option value="CANCELLED">Cancelled</option>
                      </select>

                      {(taskSearch || taskCategoryFilter !== 'ALL' || taskStatusFilter !== 'ALL') && (
                        <button
                          type="button"
                          onClick={() => {
                            setTaskSearch('');
                            setTaskCategoryFilter('ALL');
                            setTaskStatusFilter('ALL');
                          }}
                          className="h-10 px-3 rounded-xl border border-[#2b3a67] text-xs font-medium text-indigo-400 hover:text-indigo-300 bg-[#12192e] hover:bg-[#1a2542] transition-colors flex items-center gap-1.5 cursor-pointer shrink-0"
                          title="Reset Filters"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Reset</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Tasks Grid */}
                  {filteredTasks.length > 0 ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {filteredTasks.map((t) => {
                        const posCount = Number(t.positions_count || 1);
                        const assignedCnt = Number(t.assigned_count || 0);
                        const remainingPos = typeof t.remaining_positions === 'number' ? t.remaining_positions : Math.max(0, posCount - assignedCnt);
                        const staffingPct = Math.min(100, Math.round((assignedCnt / Math.max(1, posCount)) * 100));
                        const isDescExpanded = Boolean(expandedTaskDescriptions[t.task_id]);
                        const deadlineDate = t.application_deadline ? new Date(`${String(t.application_deadline).split('T')[0]}T00:00:00`) : null;
                        const todayStart = new Date();
                        todayStart.setHours(0, 0, 0, 0);
                        const isDeadlinePassed = Boolean(deadlineDate && !Number.isNaN(deadlineDate.getTime()) && deadlineDate < todayStart);
                        const hasOperationalHistory = Number(t.application_count || 0) > 0 || assignedCnt > 0 || t.status === 'IN_PROGRESS';
                        const certList = Array.isArray(t.required_certifications) ? t.required_certifications : [];
                        const topicList = Array.isArray(t.required_topics) ? t.required_topics : [];

                        return (
                        <div key={t.task_id} className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-5 shadow-xl hover:border-[#2b3a67] transition-all flex flex-col justify-between">
                          <div>
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <div className="flex items-center gap-2 flex-wrap mb-1">
                                  <span className="inline-block text-[10px] font-semibold text-indigo-400 uppercase tracking-wider">
                                    {t.category_name || 'General Category'}
                                  </span>
                                  {t.employer_name && (
                                    <span className="inline-block text-[10px] font-medium text-slate-400">
                                      &bull; {t.employer_name}
                                    </span>
                                  )}
                                </div>
                                <h3 className="text-base font-bold font-sora text-white leading-snug">
                                  {t.task_name}
                                </h3>
                              </div>
                              <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold border shrink-0 ${getTaskStatusBadgeStyle(t.status)}`}>
                                {t.status}
                              </span>
                            </div>

                            <div className="mt-2">
                              <p className={`text-xs text-slate-300 leading-relaxed ${isDescExpanded ? '' : 'line-clamp-2'}`}>
                                {t.description || 'No detailed description provided for this task.'}
                              </p>
                              {t.description && t.description.length > 100 && (
                                <button
                                  type="button"
                                  onClick={() => setExpandedTaskDescriptions(prev => ({ ...prev, [t.task_id]: !prev[t.task_id] }))}
                                  className="text-[11px] font-semibold text-indigo-400 hover:text-indigo-300 mt-1 cursor-pointer"
                                >
                                  {isDescExpanded ? 'Hide full description' : 'View full description'}
                                </button>
                              )}
                            </div>

                            {/* Compensation, Work Arrangement & Duration */}
                            <div className="flex flex-wrap items-center gap-2 mt-3">
                              <span className="px-2.5 py-1 rounded-lg bg-emerald-950/70 text-emerald-300 text-[11px] font-semibold border border-emerald-500/30">
                                {t.payout
                                  ? t.payout
                                  : t.payment_type === 'Hourly'
                                    ? (t.hourly_rate_min != null
                                        ? `${t.currency || 'KES'} ${Number(t.hourly_rate_min).toLocaleString()}${t.hourly_rate_max ? `–${Number(t.hourly_rate_max).toLocaleString()}` : ''} / hour`
                                        : 'Hourly')
                                    : t.payment_type === 'Fixed Budget'
                                      ? (t.fixed_budget != null
                                          ? `${t.currency || 'KES'} ${Number(t.fixed_budget).toLocaleString()} total budget`
                                          : 'Fixed Budget')
                                      : t.compensation_amount != null
                                        ? `${t.currency || 'KES'} ${Number(t.compensation_amount).toLocaleString()} (${t.payment_type})`
                                        : (t.payment_type || 'Compensation TBD')}
                              </span>

                              <span className="px-2.5 py-1 rounded-lg bg-[#12192e] text-slate-300 text-[11px] font-medium border border-[#2b3a67]">
                                {t.work_arrangement || 'Remote'}
                              </span>

                              {t.expected_duration && (
                                <span className="px-2.5 py-1 rounded-lg bg-[#12192e] text-slate-300 text-[11px] font-medium border border-[#2b3a67]">
                                  {t.expected_duration}
                                </span>
                              )}
                            </div>

                            {/* Staffing Progress & Applicant Count */}
                            <div className="mt-3.5 p-3 rounded-xl bg-[#0d1428] border border-[#1b2542] space-y-2">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-semibold text-slate-300">
                                  Staffing Progress: <strong className="text-white">{assignedCnt} / {posCount} Positions Filled</strong>
                                </span>
                                <span className={`font-semibold ${remainingPos > 0 ? 'text-indigo-300' : 'text-emerald-400'}`}>
                                  {remainingPos} {remainingPos === 1 ? 'Vacancy' : 'Vacancies'} Remaining
                                </span>
                              </div>
                              <div className="w-full h-1.5 rounded-full bg-[#151f38] overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all ${remainingPos === 0 ? 'bg-emerald-500' : 'bg-indigo-500'}`}
                                  style={{ width: `${staffingPct}%` }}
                                />
                              </div>
                              <div className="flex items-center justify-between text-[11px] text-slate-400 pt-0.5 flex-wrap gap-2">
                                <span>
                                  Applicants: <strong className="text-white">{t.active_application_count ?? t.application_count ?? 0}</strong>
                                  {t.application_count > (t.active_application_count ?? t.application_count) ? ` (${t.application_count} total)` : ''}
                                </span>
                                {deadlineDate && !Number.isNaN(deadlineDate.getTime()) && (
                                  <span className={isDeadlinePassed ? 'text-rose-400 font-semibold' : 'text-slate-400'}>
                                    Deadline: {deadlineDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}
                                    {isDeadlinePassed ? ' (Passed)' : ''}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Task Requirements Breakdown */}
                            <div className="mt-4 pt-3 border-t border-[#1b2542] space-y-2">
                              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                                Task Requirements
                              </p>
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                                <div className="p-2.5 rounded-xl bg-[#0d1428] border border-[#1b2542]">
                                  <span className="text-[10px] text-slate-400 block font-medium">Min. Verified Experience</span>
                                  <span className="font-semibold text-white mt-0.5 block text-[11px]">
                                    {t.minimum_experience_months ? `${t.minimum_experience_months} months verified` : 'None required'}
                                  </span>
                                </div>

                                <div className="p-2.5 rounded-xl bg-[#0d1428] border border-[#1b2542]">
                                  <span className="text-[10px] text-slate-400 block font-medium">Required Certifications</span>
                                  <span
                                    className="font-semibold text-white mt-0.5 block truncate text-[11px]"
                                    title={certList.map(c => c.certification_name).join(', ')}
                                  >
                                    {certList.length > 0 ? certList.map(c => c.certification_name).join(', ') : 'Not required'}
                                  </span>
                                </div>

                                <div className="p-2.5 rounded-xl bg-[#0d1428] border border-[#1b2542]">
                                  <span className="text-[10px] text-slate-400 block font-medium">Prerequisite Assessments</span>
                                  <span
                                    className="font-semibold text-white mt-0.5 block truncate text-[11px]"
                                    title={topicList.map(top => `${top.topic_name} (${top.passing_score || 70}%${top.is_mandatory === false || top.is_mandatory === 0 ? ', Optional' : ''})`).join(', ')}
                                  >
                                    {t.exam_required
                                      ? (topicList.length > 0 ? topicList.map(top => top.topic_name).join(', ') : 'Assessment Required')
                                      : 'Not required'}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </div>

                          {/* Footer Actions */}
                          <div className="mt-5 pt-3 border-t border-[#1b2542] flex items-center justify-between flex-wrap gap-2">
                            <span className="text-[11px] text-slate-500">
                              Task ID: #{t.task_id}
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => navigate(`/workforce/tasks/${t.task_id}/applicants`)}
                                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-[#2942d9] to-[#5a69f0] text-white hover:from-[#354ee0] hover:to-[#6b7aff] shadow-sm transition-all flex items-center gap-1.5 cursor-pointer"
                              >
                                <Users className="w-3.5 h-3.5" />
                                <span>Applicants ({t.application_count || 0})</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleTaskStatus(t)}
                                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#12192e] text-slate-300 hover:text-white border border-[#2b3a67] transition-all cursor-pointer"
                              >
                                {(t.status === 'ACTIVE' || t.status === 'IN_PROGRESS') ? 'Cancel Task' : 'Publish'}
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditTaskModal(t)}
                                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#12192e] text-indigo-300 hover:text-white border border-[#2b3a67] transition-all cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={hasOperationalHistory}
                                onClick={() => openDeleteTaskModal(t)}
                                className="p-1.5 rounded-lg text-rose-400 hover:text-rose-300 hover:bg-rose-950/30 border border-transparent hover:border-rose-900/40 transition-all cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                                title={
                                  hasOperationalHistory
                                    ? 'Tasks with applications or assignments cannot be deleted; cancel instead.'
                                    : 'Delete Task'
                                }
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-12 text-center shadow-xl">
                      <Briefcase className="w-9 h-9 text-slate-600 mx-auto mb-3" />
                      <p className="text-sm font-bold text-white">No tasks configured</p>
                      <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                        There are currently no tasks matching your filter criteria. Create your task to define competency requirements and unlock workforce allocation.
                      </p>
                      <button 
                        type="button" 
                        onClick={openCreateTaskModal} 
                        className="mt-4 px-4 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-[#2942d9] to-[#5a69f0] hover:from-[#354ee0] hover:to-[#6b7aff] text-white shadow-lg shadow-indigo-500/25 transition-all inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        + Create Task
                      </button>
                    </div>
                  )}
                </div>
              )}



              {/* ========================================================= */}
              {/* TAB 5: WORKFORCE ASSIGNMENTS */}
              {/* ========================================================= */}
              {activeTab === 'assignments' && (
                <AssignmentsTablePanel
                  assignments={assignmentsList}
                  onCompleteAssignment={handleCompleteAssignmentFromPanel}
                  onCancelAssignment={handleCancelAssignmentFromPanel}
                  onOpenTaskApplicants={(tid) => navigate(`/workforce/tasks/${tid}/applicants`)}
                />
              )}

              {/* ========================================================= */}
              {/* TAB: VERIFICATIONS */}
              {/* ========================================================= */}
              {activeTab === 'verifications' && (
                <div className="space-y-6 animate-in fade-in duration-200">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <h2 className="text-xl font-bold font-sora text-white tracking-tight">Profile Verifications</h2>
                      <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
                        Audit and approve candidate submitted certifications and employment tenure records. Verified entries directly populate the feature vector for ML suitability inference.
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold px-3 py-1.5 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/30">
                        {pendingVerificationsCount} Total Pending
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => fetchData()}
                        className="border-[#2b3a67] bg-[#0d1428] text-slate-200 hover:bg-[#151f38] hover:text-white"
                      >
                        <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                        Refresh Queue
                      </Button>
                    </div>
                  </div>

                  {/* Section 1: Pending Certifications */}
                  <div className="bg-[#0b1020] rounded-2xl border border-[#1b2542] shadow-xl overflow-hidden">
                    <div className="px-6 py-4 border-b border-[#1b2542] flex items-center justify-between bg-[#080d1a]">
                      <div className="flex items-center gap-2">
                        <Award className="w-4 h-4 text-cyan-400" />
                        <h3 className="text-sm font-bold font-sora text-white">
                          Pending Professional Certifications
                        </h3>
                        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-[#151f38] text-slate-300 border border-[#26355d]">
                          {verificationsData.certifications?.length || 0}
                        </span>
                        {(verificationsData.certifications || []).filter((c) => c.is_duplicate_document).length > 0 && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-rose-950/70 text-rose-300 border border-rose-500/40">
                            <AlertTriangle className="w-3 h-3" />
                            <span>
                              {(verificationsData.certifications || []).filter((c) => c.is_duplicate_document).length} Duplicate Alert(s)
                            </span>
                          </span>
                        )}
                      </div>
                    </div>

                    {verificationsData.certifications && verificationsData.certifications.length > 0 ? (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs sm:text-sm">
                          <thead>
                            <tr className="bg-[#080d1a] border-b border-[#1b2542] text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                              <th className="py-3.5 px-4 font-semibold">Agent</th>
                              <th className="py-3.5 px-4 font-semibold">Certification Name</th>
                              <th className="py-3.5 px-4 font-semibold">Issuing Org</th>
                              <th className="py-3.5 px-4 font-semibold">Credential ID / URL</th>
                              <th className="py-3.5 px-4 font-semibold">Issue / Expiry Date</th>
                              <th className="py-3.5 px-4 font-semibold">Submitted</th>
                              <th className="py-3.5 px-4 font-semibold text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#1b2542]/60 text-slate-300">
                            {verificationsData.certifications.map((c) => (
                              <tr
                                key={c.agent_cert_id}
                                className={`transition-colors ${
                                  c.is_duplicate_document
                                    ? 'bg-rose-950/20 hover:bg-rose-950/30'
                                    : 'hover:bg-[#121a36]/40'
                                }`}
                              >
                                <td className="py-3.5 px-4">
                                  <p className="font-semibold font-sora text-white leading-tight">{c.agent_name}</p>
                                  <p className="text-xs text-slate-400 font-normal">{c.agent_email}</p>
                                  <p className="text-[11px] text-slate-500 mt-0.5">
                                    {c.agent_experience_months || 0}m exp{c.agent_location ? ` • ${c.agent_location}` : ''}
                                  </p>
                                </td>
                                <td className="py-3.5 px-4 font-semibold text-slate-200">
                                  {c.certification_name}
                                  <span className="block text-[10px] font-semibold text-amber-300 mt-0.5">{c.status}</span>
                                </td>
                                <td className="py-3.5 px-4 text-slate-300">
                                  {c.issuing_organization || '—'}
                                </td>
                                <td className="py-3.5 px-4 space-y-1">
                                  {c.certificate_number && (
                                    <p className="font-mono text-xs text-indigo-300">{c.certificate_number}</p>
                                  )}
                                  <div className="flex items-center gap-2 flex-wrap">
                                    {c.credential_url ? (
                                      <a
                                        href={c.credential_url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 text-xs text-cyan-400 hover:text-cyan-300 hover:underline"
                                      >
                                        <span>Verify Link</span>
                                        <ExternalLink className="w-3 h-3" />
                                      </a>
                                    ) : (
                                      <span className="text-[11px] text-slate-500">No URL</span>
                                    )}
                                    {c.has_document ? (
                                      <button
                                        type="button"
                                        onClick={() => handleInspectCertDocument(c.agent_cert_id || c.agent_certification_id)}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-950/50 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-900/60 cursor-pointer"
                                        title={c.document_original_name || 'Inspect uploaded certificate document'}
                                      >
                                        <FileText className="w-3 h-3" />
                                        <span>Inspect Document</span>
                                      </button>
                                    ) : (
                                      <span className="text-[11px] text-slate-500">No file</span>
                                    )}
                                  </div>
                                  {c.has_document && c.document_original_name && (
                                    <p className="text-[10px] text-slate-400 truncate max-w-[200px]">{c.document_original_name}</p>
                                  )}
                                  {c.is_duplicate_document && (
                                    <div className="mt-1.5 p-2 rounded-lg bg-rose-950/60 border border-rose-500/40 text-[10px] text-rose-200 space-y-0.5 max-w-[240px]">
                                      <div className="flex items-center gap-1 font-bold text-rose-300">
                                        <AlertTriangle className="w-3 h-3 shrink-0" />
                                        <span>Duplicate Document Detected</span>
                                      </div>
                                      <p>
                                        Matches {c.duplicate_match_count} submission(s) by{' '}
                                        {(c.duplicate_matches || [])
                                          .slice(0, 2)
                                          .map((m) => `${m.agent_name} (${m.certificate_number})`)
                                          .join(', ')}
                                      </p>
                                      {c.document_sha256_short && (
                                        <p className="font-mono text-[9px] text-rose-300/80">
                                          SHA-256: {c.document_sha256_short}&hellip;
                                        </p>
                                      )}
                                    </div>
                                  )}
                                </td>
                                <td className="py-3.5 px-4 text-xs text-slate-300">
                                  <span>{c.issue_date}</span>
                                  {c.expiry_date ? <span> &rarr; {c.expiry_date}</span> : <span className="text-slate-500"> (No Expiry)</span>}
                                </td>
                                <td className="py-3.5 px-4 text-xs text-slate-400">
                                  {(c.submitted_at || c.created_at) ? new Date(c.submitted_at || c.created_at).toLocaleDateString() : '—'}
                                </td>
                                <td className="py-3.5 px-4 text-right">
                                  <div className="flex items-center justify-end gap-2">
                                    <Button
                                      size="sm"
                                      className="text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-medium border border-emerald-500/40 shadow-sm"
                                      disabled={isReviewingAction}
                                      onClick={() => handleApproveCertification(c.agent_cert_id)}
                                    >
                                      Approve
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="text-xs text-rose-400 hover:bg-rose-500/10 hover:text-rose-300 border border-transparent hover:border-rose-500/30"
                                      disabled={isReviewingAction}
                                      onClick={() => handleOpenRejectModal('certification', c.agent_cert_id, c.certification_name)}
                                    >
                                      Reject
                                    </Button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="p-8 text-center text-slate-400 bg-[#0b1020]">
                        <Award className="w-6 h-6 text-slate-500 mx-auto mb-2" />
                        <p className="text-sm font-semibold font-sora text-slate-200">No pending certifications</p>
                        <p className="text-xs text-slate-400 mt-0.5">All candidate submitted credentials have been audited.</p>
                      </div>
                    )}
                  </div>

                  {/* Section 2: Pending Work Experience */}
                  <div className="bg-[#0b1020] rounded-2xl border border-[#1b2542] shadow-xl overflow-hidden">
                    <div className="px-6 py-4 border-b border-[#1b2542] flex items-center justify-between bg-[#080d1a]">
                      <div className="flex items-center gap-2">
                        <Briefcase className="w-4 h-4 text-cyan-400" />
                        <h3 className="text-sm font-bold font-sora text-white">
                          Pending Work Experience Tenures
                        </h3>
                        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-[#151f38] text-slate-300 border border-[#26355d]">
                          {verificationsData.experiences?.length || 0}
                        </span>
                      </div>
                    </div>

                    {verificationsData.experiences && verificationsData.experiences.length > 0 ? (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs sm:text-sm">
                          <thead>
                            <tr className="bg-[#080d1a] border-b border-[#1b2542] text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                              <th className="py-3.5 px-4 font-semibold">Agent</th>
                              <th className="py-3.5 px-4 font-semibold">Role &amp; Company</th>
                              <th className="py-3.5 px-4 font-semibold">Category</th>
                              <th className="py-3.5 px-4 font-semibold">Tenure Period</th>
                              <th className="py-3.5 px-4 font-semibold">Supervisor Reference</th>
                              <th className="py-3.5 px-4 font-semibold">Submitted</th>
                              <th className="py-3.5 px-4 font-semibold text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#1b2542]/60 text-slate-300">
                            {verificationsData.experiences.map((exp) => (
                              <tr key={exp.experience_id} className="hover:bg-[#121a36]/40 transition-colors">
                                <td className="py-3.5 px-4">
                                  <p className="font-semibold font-sora text-white leading-tight">{exp.agent_name}</p>
                                  <p className="text-xs text-slate-400 font-normal">{exp.agent_email}</p>
                                </td>
                                <td className="py-3.5 px-4">
                                  <p className="font-semibold font-sora text-white leading-tight">{exp.job_title}</p>
                                  <p className="text-xs text-slate-400 font-normal">{exp.company}</p>
                                </td>
                                <td className="py-3.5 px-4">
                                  <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-indigo-500/10 text-indigo-300 border border-indigo-500/30">
                                    {exp.work_category}
                                  </span>
                                </td>
                                <td className="py-3.5 px-4 text-xs text-slate-300">
                                  <span>{exp.start_date} &rarr; {exp.is_current ? 'Present' : (exp.end_date || 'Ongoing')}</span>
                                </td>
                                <td className="py-3.5 px-4 max-w-xs text-xs">
                                  {(exp.supervisor_name || exp.supervisor_email || exp.supervisor_phone) ? (
                                    <div className="p-3 rounded-xl bg-[#0d1428] border border-[#1e2a4a] space-y-1.5 shadow-sm">
                                      <div className="flex items-center gap-1.5 font-bold text-slate-200">
                                        <UserCheck className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                                        <span className="truncate">{exp.supervisor_name || 'Former Employer / Manager'}</span>
                                      </div>

                                      {exp.supervisor_email && (
                                        <div className="flex items-center gap-1.5">
                                          <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                          <a 
                                            href={`mailto:${exp.supervisor_email}?subject=VerifyMesh%20Employment%20Verification%20for%20${encodeURIComponent(exp.agent_name || 'Candidate')}&body=Dear%20${encodeURIComponent(exp.supervisor_name || 'Manager')},%0D%0A%0D%0AWe%20are%20verifying%20prior%20employment%20for%20${encodeURIComponent(exp.agent_name || 'the candidate')}%20as%20${encodeURIComponent(exp.job_title)}%20at%20${encodeURIComponent(exp.company)}.%20Could%20you%20please%20confirm%20if%20their%20tenure%20is%20accurate?%0D%0A%0D%0AThank%20you,%0D%0AVerifyMesh%20Administration`}
                                            className="text-xs text-cyan-400 hover:text-cyan-300 hover:underline font-medium truncate"
                                            title="Click to send verification email"
                                          >
                                            {exp.supervisor_email}
                                          </a>
                                        </div>
                                      )}

                                      {exp.supervisor_phone && (
                                        <div className="flex items-center gap-1.5">
                                          <Phone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                          <a 
                                            href={`tel:${exp.supervisor_phone}`}
                                            className="text-xs text-slate-200 hover:text-white font-medium"
                                            title="Click to call supervisor"
                                          >
                                            {exp.supervisor_phone}
                                          </a>
                                        </div>
                                      )}

                                      <div className="pt-1 border-t border-[#1e2a4a] text-[10px] text-slate-400 italic">
                                        Contact former employer to verify tenure, then Approve or Reject below.
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="p-2 rounded-lg bg-[#0d1428]/60 border border-dashed border-[#1e2a4a] text-slate-500 italic text-[11px]">
                                      No supervisor contact details provided
                                    </div>
                                  )}
                                </td>

                                <td className="py-3.5 px-4 text-xs text-slate-400">
                                  {exp.submitted_at ? new Date(exp.submitted_at).toLocaleDateString() : '—'}
                                </td>
                                <td className="py-3.5 px-4 text-right">
                                  <div className="flex items-center justify-end gap-2">
                                    <Button
                                      size="sm"
                                      className="text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-medium border border-emerald-500/40 shadow-sm"
                                      disabled={isReviewingAction}
                                      onClick={() => handleApproveExperience(exp.experience_id)}
                                    >
                                      Approve
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="text-xs text-rose-400 hover:bg-rose-500/10 hover:text-rose-300 border border-transparent hover:border-rose-500/30"
                                      disabled={isReviewingAction}
                                      onClick={() => handleOpenRejectModal('experience', exp.experience_id, `${exp.job_title} at ${exp.company}`)}
                                    >
                                      Reject
                                    </Button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="p-8 text-center text-slate-400 bg-[#0b1020]">
                        <Briefcase className="w-6 h-6 text-slate-500 mx-auto mb-2" />
                        <p className="text-sm font-semibold font-sora text-slate-200">No pending work experience entries</p>
                        <p className="text-xs text-slate-400 mt-0.5">All agent submitted work history has been reviewed.</p>
                      </div>
                    )}
                  </div>

                  {/* Section 3: Assessment Retake Requests */}
                  <div className="bg-[#0b1020] rounded-2xl border border-[#1b2542] shadow-xl overflow-hidden">
                    <div className="px-6 py-4 border-b border-[#1b2542] flex items-center justify-between bg-[#080d1a]">
                      <div className="flex items-center gap-2">
                        <RotateCcw className="w-4 h-4 text-amber-400" />
                        <h3 className="text-sm font-bold font-sora text-white">
                          Assessment Retake Requests
                        </h3>
                        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-[#151f38] text-slate-300 border border-[#26355d]">
                          {pendingRetakeRequestsCount} Pending
                        </span>
                      </div>
                    </div>

                    {retakeRequests.length > 0 ? (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs sm:text-sm">
                          <thead>
                            <tr className="bg-[#080d1a] border-b border-[#1b2542] text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                              <th className="py-3.5 px-4 font-semibold">Agent</th>
                              <th className="py-3.5 px-4 font-semibold">Topic</th>
                              <th className="py-3.5 px-4 font-semibold">Attempts Used</th>
                              <th className="py-3.5 px-4 font-semibold">Appeal Reason</th>
                              <th className="py-3.5 px-4 font-semibold">Status</th>
                              <th className="py-3.5 px-4 font-semibold text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#1b2542]/60 text-slate-300">
                            {retakeRequests.map((rr) => (
                              <tr key={rr.request_id} className="hover:bg-[#121a36]/40 transition-colors">
                                <td className="py-3.5 px-4">
                                  <p className="font-semibold font-sora text-white leading-tight">{rr.agent_name}</p>
                                  <p className="text-xs text-slate-400 font-normal">{rr.agent_email}</p>
                                </td>
                                <td className="py-3.5 px-4 font-semibold text-indigo-300">{rr.topic_name}</td>
                                <td className="py-3.5 px-4 font-mono text-xs">{rr.attempts_used ?? 0}</td>
                                <td className="py-3.5 px-4 text-xs text-slate-300 max-w-xs">{rr.reason}</td>
                                <td className="py-3.5 px-4">
                                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                    rr.status === 'APPROVED'
                                      ? 'bg-emerald-950/60 text-emerald-300 border-emerald-500/30'
                                      : rr.status === 'DENIED'
                                      ? 'bg-rose-950/60 text-rose-300 border-rose-500/30'
                                      : 'bg-amber-950/60 text-amber-300 border-amber-500/30'
                                  }`}>
                                    {rr.status}
                                  </span>
                                  {rr.review_notes && (
                                    <p className="text-[10px] text-slate-400 mt-1">{rr.review_notes}</p>
                                  )}
                                </td>
                                <td className="py-3.5 px-4 text-right">
                                  {rr.status === 'PENDING' ? (
                                    <div className="flex items-center justify-end gap-2">
                                      <Button
                                        size="sm"
                                        className="text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-medium border border-emerald-500/40"
                                        disabled={isReviewingAction}
                                        onClick={() => handleReviewRetake(rr.request_id, 'APPROVED', 'Approved extra assessment attempt')}
                                      >
                                        Grant Extra Attempt
                                      </Button>
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        className="text-xs text-rose-400 hover:bg-rose-500/10 hover:text-rose-300"
                                        disabled={isReviewingAction}
                                        onClick={() => setRetakeReviewModal({ isOpen: true, request: rr, decision: 'DENIED', notes: '' })}
                                      >
                                        Deny
                                      </Button>
                                    </div>
                                  ) : (
                                    <span className="text-[11px] text-slate-500">
                                      {rr.reviewer_name ? `By ${rr.reviewer_name}` : 'Reviewed'}
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="p-8 text-center text-slate-400 bg-[#0b1020]">
                        <RotateCcw className="w-6 h-6 text-slate-500 mx-auto mb-2" />
                        <p className="text-sm font-semibold font-sora text-slate-200">No assessment retake requests</p>
                        <p className="text-xs text-slate-400 mt-0.5">Agent appeals for extra assessment attempts will appear here.</p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </main>

        {retakeReviewModal.isOpen && retakeReviewModal.request && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
            <div className="w-full max-w-md bg-[#0d1428] rounded-2xl shadow-2xl border border-[#2b3a67] p-6 text-white space-y-4">
              <h3 className="text-base font-bold font-sora text-white">Deny Retake Request</h3>
              <p className="text-xs text-slate-400">
                Agent: <strong className="text-white">{retakeReviewModal.request.agent_name}</strong> &bull; Topic: <strong className="text-indigo-300">{retakeReviewModal.request.topic_name}</strong>
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Denial Reason <span className="text-rose-400">*</span>
                </label>
                <textarea
                  rows={3}
                  value={retakeReviewModal.notes}
                  onChange={(e) => setRetakeReviewModal(prev => ({ ...prev, notes: e.target.value }))}
                  placeholder="Provide an explanation visible to the agent..."
                  className="w-full px-3 py-2 rounded-xl bg-[#080d1c] border border-[#232f52] text-xs text-white focus:outline-none focus:border-rose-500"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRetakeReviewModal({ isOpen: false, request: null, decision: 'DENIED', notes: '' })}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!retakeReviewModal.notes.trim() || isReviewingAction}
                  onClick={() => handleReviewRetake(retakeReviewModal.request.request_id, 'DENIED', retakeReviewModal.notes)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer disabled:opacity-50"
                >
                  Confirm Denial
                </button>
              </div>
            </div>
          </div>
        )}
      </div>


      {/* ================================================================= */}
      {/* MODAL: INSPECT AGENT PROFILE & VERIFICATION DOSSIER */}
      {/* ================================================================= */}
      <AgentDossierModal
        isOpen={Boolean(isAgentModalOpen && selectedAgent)}
        agent={selectedAgent}
        profile={selectedAgentProfile}
        isLoading={isLoadingAgentProfile}
        onClose={() => {
          setIsAgentModalOpen(false);
          setSelectedAgent(null);
          setSelectedAgentProfile(null);
        }}
        onOpenTaskApplicants={(tid) => navigate(`/workforce/tasks/${tid}/applicants`)}
      />



      {/* ================================================================= */}
      {/* MODAL: INSPECT ELIGIBILITY REVIEW */}
      {/* ================================================================= */}
      {isReviewModalOpen && selectedReview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-xl bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 text-white shadow-2xl relative space-y-5 max-h-[90vh] overflow-y-auto">
            {/* Header */}
            <div className="flex items-start justify-between pb-3 border-b border-[#1b2542]">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold text-indigo-400 uppercase tracking-wider">
                    ELIGIBILITY EVALUATION #{selectedReview.evaluation_id}
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${getReviewStatusBadgeStyle(selectedReview.review_status)}`}>
                    {selectedReview.review_status}
                  </span>
                </div>
                <h3 className="text-base font-bold font-sora text-white mt-1">
                  {selectedReview.agent_name}
                </h3>
                <p className="text-xs text-slate-400">
                  Target Role: <strong className="text-slate-200">{selectedReview.task_name}</strong> &bull; {selectedReview.evaluated_at ? new Date(selectedReview.evaluated_at).toLocaleString() : ''}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setIsReviewModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {isLoadingReviewDetail ? (
              <div className="py-8 text-center">
                <div className="w-7 h-7 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                <p className="text-xs text-slate-400">Loading evaluation checks...</p>
              </div>
            ) : (
              <div className="space-y-4">
                {/* System Evaluation Summary Card */}
                <div className="p-4 rounded-xl bg-[#0d1428] border border-[#1e2a4a] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                      Automated Evaluation Verdict
                    </span>
                    <span className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${
                      selectedReview.eligibility_status === 'ELIGIBLE' 
                        ? 'bg-emerald-950/60 text-emerald-400 border-emerald-500/40'
                        : selectedReview.eligibility_status === 'PENDING_REVIEW'
                        ? 'bg-amber-950/60 text-amber-300 border-amber-500/40'
                        : 'bg-rose-950/60 text-rose-400 border-rose-500/40'
                    }`}>
                      {selectedReview.eligibility_status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {selectedReview.explanation || 'Automated deterministic rule evaluation executed across candidate credentials and assessment history.'}
                  </p>
                </div>

                {/* Individual Requirement Checks Breakdown */}
                {reviewDetail?.checks?.length > 0 && (
                  <div>
                    <h5 className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2.5">
                      Deterministic Qualification Checks
                    </h5>
                    <div className="space-y-2">
                      {reviewDetail.checks.map((chk) => (
                        <div key={chk.check_id} className="p-3 rounded-xl bg-[#0d1428] border border-[#1e2a4a] flex items-center justify-between text-xs">
                          <div>
                            <span className="font-semibold text-white block">{chk.requirement_type}</span>
                            <span className="text-slate-400 block text-[11px] mt-0.5">
                              Expected: <strong className="text-slate-300">{chk.expected_value}</strong> &bull; Actual: <strong className="text-slate-300">{chk.actual_value || 'None'}</strong>
                            </span>
                            {chk.failure_reason && (
                              <span className="text-[10px] text-rose-400 block mt-1">
                                &bull; {chk.failure_reason}
                              </span>
                            )}
                          </div>
                          <span className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                            chk.passed 
                              ? 'bg-emerald-950/60 text-emerald-400 border-emerald-500/40' 
                              : 'bg-rose-950/60 text-rose-400 border-rose-500/40'
                          }`}>
                            {chk.passed ? 'PASSED' : 'FAILED'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Human-in-the-Loop Review Actions */}
                {selectedReview.review_status === 'PENDING' ? (
                  <div className="p-4 rounded-xl bg-[#0d1428] border border-indigo-500/30 space-y-3">
                    <span className="text-[11px] font-bold text-indigo-300 uppercase tracking-wider block">
                      Workforce Officer Decision
                    </span>
                    <textarea
                      rows={2}
                      value={reviewActionComment}
                      onChange={(e) => setReviewActionComment(e.target.value)}
                      placeholder="Add compliance notes or justification for this eligibility decision (optional)..."
                      className="w-full px-3 py-2 rounded-xl bg-[#080d1a] border border-[#1e2a4a] text-white placeholder:text-slate-500 text-xs focus:outline-none focus:border-indigo-500 transition-all"
                    />
                    <div className="flex items-center justify-end gap-2.5 pt-1">
                      <button
                        type="button"
                        disabled={isSubmittingReviewDecision}
                        onClick={() => handleReviewDecisionSubmit('REJECTED')}
                        className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white shadow-md disabled:opacity-50 cursor-pointer transition-all flex items-center gap-1.5"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Reject Eligibility
                      </button>
                      <button
                        type="button"
                        disabled={isSubmittingReviewDecision}
                        onClick={() => handleReviewDecisionSubmit('APPROVED')}
                        className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-gradient-to-r from-emerald-600 to-teal-500 hover:brightness-110 text-white shadow-md disabled:opacity-50 cursor-pointer transition-all flex items-center gap-1.5"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Approve Eligibility
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a] text-xs space-y-1">
                    <span className="text-[10px] text-slate-400 block uppercase font-bold">Officer Review Record</span>
                    <p className="text-slate-300">
                      Decided as <strong className="text-white font-semibold">{selectedReview.review_status}</strong>
                      {selectedReview.reviewer_name ? ` by ${selectedReview.reviewer_name}` : ''}
                      {selectedReview.reviewed_at ? ` on ${new Date(selectedReview.reviewed_at).toLocaleString()}` : ''}.
                    </p>
                    {selectedReview.review_comments && (
                      <p className="text-slate-400 italic text-[11px] mt-1">
                        &quot;{selectedReview.review_comments}&quot;
                      </p>
                    )}
                  </div>
                )}

                {/* Footer Close Button */}
                <div className="pt-2 flex justify-end border-t border-[#1b2542]">
                  <button
                    type="button"
                    onClick={() => setIsReviewModalOpen(false)}
                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#151f38] hover:bg-[#1c294d] text-white border border-[#2b3a67] transition-all cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: REJECT VERIFICATION SUBMISSION */}
      {/* ================================================================= */}
      {rejectionModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
          <div
            className="w-full max-w-md bg-[#0b1020] rounded-2xl shadow-2xl border border-[#202e52] p-6 text-[#e8ebf7] relative space-y-4"
            role="dialog"
            aria-modal="true"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#1b2542]">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-lg bg-rose-500/10 text-rose-400 border border-rose-500/20">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <h3 className="text-base font-bold font-sora text-white">Reject Verification Request</h3>
              </div>
              <button
                type="button"
                onClick={() => setRejectionModal({ isOpen: false, type: null, id: null, title: '', reason: '' })}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-[#151f38] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4 text-xs sm:text-sm text-slate-300">
              <p className="text-xs text-slate-300">
                You are rejecting verification for: <strong className="text-white font-semibold">{rejectionModal.title}</strong>.
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Rejection Reason <span className="text-rose-400">*</span>
                </label>
                <textarea
                  rows={3}
                  value={rejectionModal.reason}
                  onChange={(e) => setRejectionModal({ ...rejectionModal, reason: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[#080d1a] border border-[#1b2542] text-xs sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 transition-colors"
                  placeholder="Explain why this credential or experience claim was rejected (e.g. invalid credential ID, unverified employer, expired certificate)..."
                  required
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setRejectionModal({ isOpen: false, type: null, id: null, title: '', reason: '' })}
                  className="text-slate-400 hover:text-white hover:bg-[#151f38]"
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  className="bg-rose-600 hover:bg-rose-700 text-white font-medium border border-rose-500/30"
                  disabled={isReviewingAction || !rejectionModal.reason?.trim()}
                  onClick={handleSubmitRejection}
                >
                  {isReviewingAction ? 'Submitting...' : 'Confirm Rejection'}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL: DELETE TASK CONFIRMATION */}
      {/* ========================================================= */}
      {isDeleteModalOpen && taskToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
          <div
            className="w-full max-w-md bg-[#0b1020] rounded-2xl shadow-2xl border border-[#202e52] p-6 text-[#e8ebf7]"
            role="dialog"
            aria-modal="true"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-950/70 text-rose-400 flex items-center justify-center shrink-0 border border-rose-500/30">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div>
                <p className="font-bold text-white text-sm font-sora">
                  Permanently delete &ldquo;{taskToDelete?.task_name}&rdquo;?
                </p>
                <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                  This action cannot be undone. The task, its prerequisites, assessment topic links, and candidate applications will be permanently removed.
                </p>
              </div>
            </div>

            <div className="pt-4 mt-4 flex items-center justify-end gap-2.5 border-t border-[#1b2542]">
              <button
                type="button"
                onClick={() => {
                  setIsDeleteModalOpen(false);
                  setTaskToDelete(null);
                }}
                disabled={isDeletingTask}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#12192e] text-slate-300 hover:text-white border border-[#2b3a67] transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteTask}
                disabled={isDeletingTask}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-900/30 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isDeletingTask ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL: TASK APPLICANTS & ASSIGNMENT */}
      {/* ========================================================= */}
      {isApplicantsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
          <div
            className="w-full max-w-6xl max-h-[90vh] bg-[#0b1020] rounded-2xl shadow-2xl border border-[#202e52] flex flex-col overflow-hidden transition-all text-[#e8ebf7]"
            role="dialog"
            aria-modal="true"
          >
            {/* Header */}
            <div className="p-5 sm:p-6 border-b border-[#1b2542] flex items-center justify-between bg-[#0d1428]">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-950/70 text-indigo-300 border border-indigo-500/30">
                    {selectedTaskForApplicants?.category_name || 'General'}
                  </span>
                  <span className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${getCompetencyBadgeStyle(selectedTaskForApplicants?.minimum_competency)}`}>
                    Min. {selectedTaskForApplicants?.minimum_competency || 'ELIGIBLE'}
                  </span>
                  <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-950/60 text-emerald-300 border border-emerald-500/30">
                    {selectedTaskForApplicants?.assigned_count ?? taskApplicants.filter(a => a.status === 'Assigned').length}/
                    {selectedTaskForApplicants?.positions_count || 1} Assigned
                  </span>
                </div>
                <h3 className="text-base sm:text-lg font-bold font-sora text-white mt-1">
                  Applicants for &ldquo;{selectedTaskForApplicants?.task_name}&rdquo;
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Review applicant Stage 1 prerequisite compliance, Stage 2 advisory fit, and authoritatively assign candidates.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsApplicantsModalOpen(false);
                  setSelectedTaskForApplicants(null);
                  setTaskApplicants([]);
                  setApplicantSortBy('fit_desc');
                  setApplicantEligibilityFilter('ALL');
                  setHighlightedApplicantId(null);
                }}
                className="text-slate-400 hover:text-white p-2 rounded-xl hover:bg-[#151f38] transition-colors cursor-pointer"
                aria-label="Close dialog"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Content Body */}
            <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-4">
              {isLoadingApplicants ? (
                <div className="py-12 text-center space-y-3">
                  <div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin mx-auto" />
                  <p className="text-xs font-medium text-slate-400">Loading candidate applicants...</p>
                </div>
              ) : taskApplicants.length === 0 ? (
                <div className="py-12 text-center bg-[#0d1428] rounded-xl border border-dashed border-[#1b2542] p-8">
                  <Users className="w-10 h-10 text-slate-600 mx-auto mb-2.5" />
                  <p className="text-sm font-semibold text-white">No Applications Yet</p>
                  <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                    No agents have submitted an application for this task yet. Applications appear here as soon as eligible candidates apply.
                  </p>
                </div>
              ) : (() => {
                const remainingPositions =
                  selectedTaskForApplicants?.remaining_positions ??
                  Math.max(
                    0,
                    (selectedTaskForApplicants?.positions_count || 1) -
                      taskApplicants.filter(a => a.status === 'Assigned').length
                  );

                return (
                <div className="space-y-5">
                  {/* Side-by-Side Candidate Comparison & ML Ranking Matrix */}
                  <div className="rounded-xl border border-[#1b2542] bg-[#0d1428] overflow-hidden shadow-lg">
                    {/* Panel Header */}
                    <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-[#0d1428]">
                      <div>
                        <div className="flex items-center gap-2">
                          <BrainCircuit className="w-4 h-4 text-indigo-400 shrink-0" />
                          <h4 className="text-xs sm:text-sm font-bold font-sora text-white">
                            Candidate Comparison &amp; Stage 2 ML Ranking
                          </h4>
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Stage 1 prerequisites remain a hard gate; Stage 2 LR v3 (&tau; = 0.60) provides advisory ranking among eligible candidates.
                        </p>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-950/60 text-emerald-300 border border-emerald-500/30">
                          Eligible: {applicantSummary.eligibleCount}
                        </span>
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-950/60 text-rose-300 border border-rose-500/30">
                          Blocked: {applicantSummary.ineligibleCount}
                        </span>
                        {applicantSummary.topApplicant && (
                          <span className="px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-indigo-950/70 text-indigo-200 border border-indigo-500/40">
                            Top Advisory Fit: {applicantSummary.topApplicant.full_name} ({applicantSummary.topApplicant.suitability_percent}%)
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Toolbar Row */}
                    <div className="px-4 py-2.5 bg-[#070b14]/80 border-y border-[#1b2542] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setApplicantEligibilityFilter('ALL')}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer ${
                            applicantEligibilityFilter === 'ALL'
                              ? 'bg-indigo-600 text-white border-indigo-500'
                              : 'bg-[#0d1428] text-slate-300 border-[#1b2542] hover:border-[#2b3a67]'
                          }`}
                        >
                          All ({applicantSummary.total})
                        </button>
                        <button
                          type="button"
                          onClick={() => setApplicantEligibilityFilter('ELIGIBLE')}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer ${
                            applicantEligibilityFilter === 'ELIGIBLE'
                              ? 'bg-emerald-700 text-white border-emerald-500'
                              : 'bg-[#0d1428] text-slate-300 border-[#1b2542] hover:border-[#2b3a67]'
                          }`}
                        >
                          Stage 1 Eligible ({applicantSummary.eligibleCount})
                        </button>
                        <button
                          type="button"
                          onClick={() => setApplicantEligibilityFilter('INELIGIBLE')}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer ${
                            applicantEligibilityFilter === 'INELIGIBLE'
                              ? 'bg-rose-700 text-white border-rose-500'
                              : 'bg-[#0d1428] text-slate-300 border-[#1b2542] hover:border-[#2b3a67]'
                          }`}
                        >
                          Blocked ({applicantSummary.ineligibleCount})
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <ArrowUpDown className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                        <select
                          aria-label="Sort candidate comparison table"
                          value={applicantSortBy}
                          onChange={(e) => setApplicantSortBy(e.target.value)}
                          className="px-2.5 py-1 rounded-lg bg-[#0d1428] border border-[#2b3a67] text-xs font-medium text-slate-200 focus:outline-none focus:border-indigo-400 cursor-pointer"
                        >
                          <option value="fit_desc">Sort: Stage 2 Fit % (Highest)</option>
                          <option value="score_desc">Sort: Assessment Score (Highest)</option>
                          <option value="exp_desc">Sort: Verified Experience (Highest)</option>
                          <option value="applied_desc">Sort: Most Recently Applied</option>
                        </select>
                      </div>
                    </div>

                    {/* Responsive Matrix Table */}
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-[#1b2542] bg-[#070b14]/60 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            <th className="py-2.5 px-3 whitespace-nowrap">Rank</th>
                            <th className="py-2.5 px-3 whitespace-nowrap">Candidate</th>
                            <th className="py-2.5 px-3 whitespace-nowrap">Stage 1 Gate</th>
                            <th className="py-2.5 px-3 whitespace-nowrap">Verified Exp</th>
                            <th className="py-2.5 px-3 whitespace-nowrap">Certs</th>
                            <th className="py-2.5 px-3 whitespace-nowrap">Assessment</th>
                            <th className="py-2.5 px-3 whitespace-nowrap">Stage 2 Fit (Advisory)</th>
                            <th className="py-2.5 px-3 text-right whitespace-nowrap">Quick Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1b2542]/70">
                          {displayedApplicants.length === 0 ? (
                            <tr>
                              <td colSpan={8} className="py-6 px-4 text-center text-slate-400">
                                <p className="text-xs mb-2">No applicants match the current filter.</p>
                                <button
                                  type="button"
                                  onClick={() => setApplicantEligibilityFilter('ALL')}
                                  className="px-3 py-1 rounded-lg text-xs font-semibold bg-[#15203d] text-indigo-300 hover:text-white border border-[#2b3a67] cursor-pointer"
                                >
                                  Reset Filter to All
                                </button>
                              </td>
                            </tr>
                          ) : (
                            displayedApplicants.map((app) => {
                              const isAssignedRow = app.status === 'Assigned';
                              const isShortlistedRow = app.status === 'Shortlisted';
                              const isRejectedRow = app.status === 'Rejected';

                              const missingGates = [];
                              if (app.prerequisites) {
                                if (!app.prerequisites.exp_met) missingGates.push('Exp');
                                if (!app.prerequisites.cert_met) missingGates.push('Cert');
                                if (!app.prerequisites.assessment_met) missingGates.push('Assessment');
                              }

                              const hasStage2Score =
                                Boolean(app.meets_prerequisites) &&
                                app.suitability_percent !== null &&
                                app.suitability_percent !== undefined;

                              const tierCode = app.advisory_tier_code;
                              const tierName = app.advisory_tier || app.suitability_label;
                              const barColorClass =
                                tierName === 'Strong Fit' || tierCode === 'strong'
                                  ? 'bg-emerald-500'
                                  : tierName === 'Moderate Fit' || tierCode === 'moderate'
                                  ? 'bg-blue-500'
                                  : 'bg-amber-500';
                              const tierTextClass =
                                tierName === 'Strong Fit' || tierCode === 'strong'
                                  ? 'text-emerald-300'
                                  : tierName === 'Moderate Fit' || tierCode === 'moderate'
                                  ? 'text-blue-300'
                                  : 'text-amber-300';

                              return (
                                <tr key={`matrix-${app.application_id}`} className="hover:bg-[#111933]/80 transition-colors">
                                  {/* Rank */}
                                  <td className="py-2.5 px-3 whitespace-nowrap">
                                    {app.eligible_rank ? (
                                      <span
                                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                          app.eligible_rank === 1
                                            ? 'bg-emerald-600/90 text-white border border-emerald-400/60'
                                            : 'bg-indigo-950 text-indigo-300 border border-indigo-500/40'
                                        }`}
                                      >
                                        #{app.eligible_rank}
                                      </span>
                                    ) : (
                                      <span className="text-slate-500">&mdash;</span>
                                    )}
                                  </td>

                                  {/* Candidate */}
                                  <td className="py-2.5 px-3">
                                    <div className="font-semibold text-white whitespace-nowrap">{app.full_name}</div>
                                    <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                      <span
                                        className={`px-1.5 py-0.2 rounded text-[10px] font-semibold border ${
                                          isAssignedRow
                                            ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40'
                                            : isShortlistedRow
                                            ? 'bg-blue-950/70 text-blue-300 border-blue-500/40'
                                            : isRejectedRow
                                            ? 'bg-rose-950/70 text-rose-300 border-rose-500/40'
                                            : 'bg-slate-900/70 text-slate-400 border-slate-700/50'
                                        }`}
                                      >
                                        {app.status}
                                      </span>
                                      {app.live_check_status && app.live_check_status !== 'NOT_REQUESTED' && (
                                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[10px] font-medium bg-amber-950/60 text-amber-300 border border-amber-500/30">
                                          <Video className="w-2.5 h-2.5" />
                                          {app.live_check_status}
                                        </span>
                                      )}
                                    </div>
                                  </td>

                                  {/* Stage 1 Gate */}
                                  <td className="py-2.5 px-3 whitespace-nowrap">
                                    {app.meets_prerequisites ? (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-950/70 text-emerald-300 border border-emerald-500/40">
                                        <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                                        Eligible
                                      </span>
                                    ) : (
                                      <div>
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-950/70 text-rose-300 border border-rose-500/40">
                                          <XCircle className="w-3 h-3 text-rose-400" />
                                          Blocked
                                        </span>
                                        {missingGates.length > 0 && (
                                          <div className="text-[10px] text-rose-300/80 mt-0.5">
                                            Missing: {missingGates.join(', ')}
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </td>

                                  {/* Verified Exp */}
                                  <td className="py-2.5 px-3 whitespace-nowrap">
                                    <span className="inline-flex items-center gap-1 font-medium text-slate-200">
                                      {app.prerequisites?.exp_met ? (
                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                      ) : (
                                        <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                                      )}
                                      {app.experience_months ?? 0} mos
                                    </span>
                                  </td>

                                  {/* Certs */}
                                  <td className="py-2.5 px-3 whitespace-nowrap">
                                    <span className="inline-flex items-center gap-1 font-medium text-slate-200">
                                      {app.prerequisites?.cert_met ? (
                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                      ) : (
                                        <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                                      )}
                                      {app.certifications?.length || 0} verified
                                    </span>
                                  </td>

                                  {/* Assessment */}
                                  <td className="py-2.5 px-3 whitespace-nowrap">
                                    <span className="inline-flex items-center gap-1 font-medium text-slate-200">
                                      {app.prerequisites?.assessment_met ? (
                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                      ) : (
                                        <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                                      )}
                                      {app.latest_score !== null && app.latest_score !== undefined
                                        ? `${app.latest_score}%`
                                        : 'Not assessed'}
                                    </span>
                                  </td>

                                  {/* Stage 2 Fit (Advisory) */}
                                  <td className="py-2.5 px-3 whitespace-nowrap">
                                    {!app.meets_prerequisites ? (
                                      <div>
                                        <span className="text-[11px] font-semibold text-slate-400">Not Scored</span>
                                        <div className="text-[10px] text-rose-300/80">Stage 1 Failed</div>
                                      </div>
                                    ) : hasStage2Score ? (
                                      <div className="space-y-1">
                                        <div className="flex items-center gap-1.5">
                                          <span className="font-bold text-white font-mono">{app.suitability_percent}%</span>
                                          <span className={`text-[10px] font-semibold ${tierTextClass}`}>
                                            {tierName}
                                          </span>
                                        </div>
                                        <div className="w-20 h-1.5 rounded-full bg-[#151f38] overflow-hidden">
                                          <div
                                            className={`h-full rounded-full ${barColorClass}`}
                                            style={{ width: `${Math.min(100, Math.max(0, Number(app.suitability_percent) || 0))}%` }}
                                          />
                                        </div>
                                      </div>
                                    ) : (
                                      <span className="text-[11px] text-slate-400">Unavailable</span>
                                    )}
                                  </td>

                                  {/* Quick Action */}
                                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                    <div className="inline-flex items-center gap-1.5 justify-end">
                                      <button
                                        type="button"
                                        onClick={() => scrollToApplicantCard(app.application_id)}
                                        className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#12192e] text-indigo-300 hover:text-white border border-[#2b3a67] transition-all cursor-pointer"
                                      >
                                        Inspect
                                      </button>
                                      {!isAssignedRow &&
                                        !isRejectedRow &&
                                        app.meets_prerequisites &&
                                        selectedTaskForApplicants?.status === 'ACTIVE' &&
                                        remainingPositions > 0 && (
                                          <button
                                            type="button"
                                            disabled={isActionProcessing}
                                            onClick={() => openAssignConfirmation(app)}
                                            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-all cursor-pointer disabled:opacity-50"
                                          >
                                            Assign
                                          </button>
                                        )}
                                      {isAssignedRow && (
                                        <span className="text-[11px] font-semibold text-emerald-400 px-1.5">
                                          Assigned
                                        </span>
                                      )}
                                      {isRejectedRow && (
                                        <span className="text-[11px] font-semibold text-rose-400 px-1.5">
                                          Rejected
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Detailed Candidate Dossiers */}
                  <div className="flex items-center justify-between pt-1">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      Detailed Candidate Dossiers ({displayedApplicants.length})
                    </h4>
                    <span className="text-[11px] text-slate-500">
                      Ordered to match comparison table above
                    </span>
                  </div>

                  <div className="space-y-4">
                  {displayedApplicants.map((app) => {
                    const isAssigned = app.status === 'Assigned';
                    const isShortlisted = app.status === 'Shortlisted';
                    const isRejected = app.status === 'Rejected';
                    const isHighlighted = highlightedApplicantId === app.application_id;

                    return (
                      <div
                        key={app.application_id}
                        id={`applicant-card-${app.application_id}`}
                        className={`p-5 rounded-xl border transition-all ${
                          isAssigned
                            ? 'bg-emerald-950/30 border-emerald-500/40'
                            : isShortlisted
                            ? 'bg-blue-950/30 border-blue-500/40'
                            : isRejected
                            ? 'bg-rose-950/20 border-rose-900/40 opacity-75'
                            : 'bg-[#0d1428] border-[#1b2542] hover:border-[#2b3a67]'
                        } ${isHighlighted ? 'ring-2 ring-indigo-400/80 shadow-lg shadow-indigo-950/50' : ''}`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1b2542]">
                          <div>
                            <div className="flex items-center gap-2">
                              <h4 className="text-sm sm:text-base font-bold text-white font-sora">{app.full_name}</h4>
                              <span
                                className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${
                                  isAssigned
                                    ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40'
                                    : isShortlisted
                                    ? 'bg-blue-950/70 text-blue-300 border-blue-500/40'
                                    : isRejected
                                    ? 'bg-rose-950/70 text-rose-300 border-rose-500/40'
                                    : 'bg-slate-900/70 text-slate-400 border-slate-700/50'
                                }`}
                              >
                                {app.status}
                              </span>
                              {app.live_check_status && app.live_check_status !== 'NOT_REQUESTED' && (
                                <span
                                  className={`px-2 py-0.5 rounded text-[11px] font-semibold border flex items-center gap-1 ${
                                    app.live_check_status === 'PASSED'
                                      ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40'
                                      : app.live_check_status === 'FAILED'
                                      ? 'bg-rose-950/70 text-rose-300 border-rose-500/40'
                                      : 'bg-amber-950/70 text-amber-300 border-amber-500/40'
                                  }`}
                                >
                                  <Video className="w-3 h-3" />
                                  {app.live_check_status === 'SCHEDULED'
                                    ? 'Live Check Scheduled'
                                    : app.live_check_status === 'PASSED'
                                    ? 'Live Check Passed'
                                    : 'Live Check Failed'}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-4 text-xs text-slate-400 mt-1 flex-wrap">
                              <span className="flex items-center gap-1">
                                <Mail className="w-3.5 h-3.5 text-slate-500" />
                                {app.email}
                              </span>
                              {app.phone && (
                                <span className="flex items-center gap-1">
                                  <Phone className="w-3.5 h-3.5 text-slate-500" />
                                  {app.phone}
                                </span>
                              )}
                              <span className="flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5 text-slate-500" />
                                Applied {new Date(app.applied_at).toLocaleDateString()}
                              </span>
                            </div>
                          </div>

                          {/* Action Buttons */}
                          <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                            {!isAssigned && !isRejected && (
                              <>
                                {app.status === 'Application Submitted' && (
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateApplicationStatus(app.application_id, 'Under Review')}
                                    disabled={isActionProcessing}
                                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#15203d] text-slate-200 hover:text-white border border-[#2b3a67] transition-all cursor-pointer"
                                  >
                                    Under Review
                                  </button>
                                )}
                                {!isShortlisted && (
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateApplicationStatus(app.application_id, 'Shortlisted')}
                                    disabled={isActionProcessing}
                                    title="Provisional shortlist only — does not assign the task"
                                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#15203d] text-indigo-300 hover:text-white border border-[#2b3a67] transition-all cursor-pointer"
                                  >
                                    Shortlist
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openScheduleLiveCheck(app)}
                                  disabled={isActionProcessing}
                                  title="Optional: schedule a 5-minute live verification check before assigning"
                                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-950/40 text-amber-300 hover:text-white border border-amber-500/40 transition-all flex items-center gap-1.5 cursor-pointer"
                                >
                                  <Video className="w-3.5 h-3.5" />
                                  <span>{app.live_check_status === 'SCHEDULED' ? 'Reschedule Check' : 'Schedule Live Check'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleUpdateApplicationStatus(app.application_id, 'Rejected')}
                                  disabled={isActionProcessing}
                                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-950/40 text-rose-300 hover:text-white border border-rose-900/50 transition-all cursor-pointer"
                                >
                                  Reject
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openAssignConfirmation(app)}
                                  disabled={
                                    isActionProcessing ||
                                    !app.meets_prerequisites ||
                                    selectedTaskForApplicants?.status !== 'ACTIVE' ||
                                    (selectedTaskForApplicants?.remaining_positions ??
                                      Math.max(0, (selectedTaskForApplicants?.positions_count || 1) - taskApplicants.filter(a => a.status === 'Assigned').length)) <= 0
                                  }
                                  title={
                                    !app.meets_prerequisites
                                      ? (app.unmet_requirements?.[0] || 'Applicant does not satisfy all mandatory prerequisites')
                                      : selectedTaskForApplicants?.status !== 'ACTIVE'
                                      ? `Task is ${selectedTaskForApplicants?.status || 'unavailable'} (must be ACTIVE)`
                                      : 'Review eligibility summary and confirm formal assignment'
                                  }
                                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white shadow-sm transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>Assign Task</span>
                                </button>
                              </>
                            )}
                            {isAssigned && (
                              <div className="flex items-center gap-2 flex-wrap justify-end">
                                <span
                                  className={`flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-lg border ${
                                    app.assignment_status === 'COMPLETED'
                                      ? 'text-indigo-200 bg-indigo-950/70 border-indigo-500/40'
                                      : 'text-emerald-300 bg-emerald-950/70 border-emerald-500/40'
                                  }`}
                                >
                                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                                  <span>
                                    {app.assignment_status === 'COMPLETED' ? 'Completed' : 'Assigned'}
                                    {app.assigned_at ? ` (${new Date(app.assigned_at).toLocaleDateString()})` : ''}
                                  </span>
                                </span>
                                {app.assignment_status !== 'COMPLETED' && (
                                  <>
                                    {app.assignment_id && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setAssignmentActionForm({
                                            type: 'complete',
                                            applicationId: app.application_id,
                                            assignmentId: app.assignment_id,
                                            notes: '',
                                          })
                                        }
                                        disabled={isActionProcessing}
                                        className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-indigo-950/60 text-indigo-200 hover:text-white border border-indigo-500/40 cursor-pointer disabled:opacity-50"
                                      >
                                        Mark Completed
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setAssignmentActionForm({
                                          type: 'cancel',
                                          applicationId: app.application_id,
                                          assignmentId: app.assignment_id || null,
                                          notes: '',
                                        })
                                      }
                                      disabled={isActionProcessing}
                                      title="Cancel assignment and reopen position"
                                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-950/40 text-amber-300 hover:text-white border border-amber-500/40 cursor-pointer disabled:opacity-50"
                                    >
                                      Cancel Assignment
                                    </button>
                                  </>
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Formal Assignment Record Summary & Lifecycle Action Form */}
                        {isAssigned && (
                          <div className="mt-3 p-3.5 rounded-xl bg-emerald-950/20 border border-emerald-500/30 text-xs space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <div className="flex items-center gap-2 flex-wrap">
                                {app.assignment_id && (
                                  <span className="font-mono font-bold text-emerald-300">
                                    Ref: VM-ASG-{String(app.assignment_id).padStart(4, '0')}
                                  </span>
                                )}
                                {app.assigned_by_name && (
                                  <span className="text-slate-300">
                                    Assigned by <strong className="text-white">{app.assigned_by_name}</strong>
                                  </span>
                                )}
                                {app.assignment_start_date && (
                                  <span className="text-slate-300">
                                    &bull; Start: <strong className="text-white">{String(app.assignment_start_date).split('T')[0]}</strong>
                                  </span>
                                )}
                                {app.assignment_end_date && (
                                  <span className="text-slate-300">
                                    &bull; End: <strong className="text-white">{String(app.assignment_end_date).split('T')[0]}</strong>
                                  </span>
                                )}
                              </div>
                              {app.assignment_status === 'COMPLETED' && app.assignment_completed_at && (
                                <span className="text-[11px] text-indigo-300 font-semibold">
                                  Completed {new Date(app.assignment_completed_at).toLocaleDateString()}
                                </span>
                              )}
                            </div>

                            {app.assignment_instructions && (
                              <p className="text-[11px] text-slate-300 leading-relaxed">
                                <span className="font-semibold text-slate-200">Instructions:</span>{' '}
                                {app.assignment_instructions}
                              </p>
                            )}
                            {app.assignment_completion_notes && (
                              <p className="text-[11px] text-indigo-200 leading-relaxed">
                                <span className="font-semibold">Completion Notes:</span>{' '}
                                {app.assignment_completion_notes}
                              </p>
                            )}

                            {assignmentActionForm.applicationId === app.application_id && (
                              <form
                                onSubmit={
                                  assignmentActionForm.type === 'complete'
                                    ? handleCompleteAssignment
                                    : handleCancelAssignment
                                }
                                className="pt-2.5 mt-2 border-t border-emerald-500/20 space-y-2"
                              >
                                <label className="block text-[11px] font-semibold text-white">
                                  {assignmentActionForm.type === 'complete'
                                    ? 'Completion Notes (Optional)'
                                    : 'Cancellation Reason (Optional)'}
                                </label>
                                <input
                                  type="text"
                                  value={assignmentActionForm.notes}
                                  onChange={(e) =>
                                    setAssignmentActionForm(prev => ({ ...prev, notes: e.target.value }))
                                  }
                                  placeholder={
                                    assignmentActionForm.type === 'complete'
                                      ? 'Summarize deliverable sign-off or completion outcome...'
                                      : 'Reason for cancelling this assignment and reopening the slot...'
                                  }
                                  className="w-full px-3 py-1.5 rounded-lg bg-[#070b14] border border-[#2b3a67] text-xs text-white focus:outline-none focus:border-indigo-500"
                                />
                                <div className="flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    disabled={isActionProcessing}
                                    onClick={() =>
                                      setAssignmentActionForm({
                                        type: null,
                                        applicationId: null,
                                        assignmentId: null,
                                        notes: '',
                                      })
                                    }
                                    className="px-3 py-1 rounded-lg text-[11px] font-semibold text-slate-400 hover:text-white cursor-pointer"
                                  >
                                    Close
                                  </button>
                                  <button
                                    type="submit"
                                    disabled={isActionProcessing}
                                    className={`px-3 py-1 rounded-lg text-[11px] font-semibold text-white cursor-pointer disabled:opacity-50 ${
                                      assignmentActionForm.type === 'complete'
                                        ? 'bg-indigo-600 hover:bg-indigo-500'
                                        : 'bg-amber-600 hover:bg-amber-500'
                                    }`}
                                  >
                                    {assignmentActionForm.type === 'complete'
                                      ? 'Confirm Completion'
                                      : 'Confirm Cancellation'}
                                  </button>
                                </div>
                              </form>
                            )}
                          </div>
                        )}

                        {/* Optional Inline Schedule Live Check Form */}
                        {liveCheckForm.applicationId === app.application_id && (
                          <form
                            onSubmit={handleScheduleLiveCheck}
                            className="mt-3 p-4 rounded-xl bg-[#070b14] border border-amber-500/40 space-y-3"
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                                <Video className="w-4 h-4" />
                                Optional Post-Shortlist Live Verification
                              </span>
                              <button
                                type="button"
                                onClick={() => setLiveCheckForm({ applicationId: null, scheduledAt: '', meetingUrl: '', notes: '' })}
                                className="text-xs text-slate-400 hover:text-white cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                                  Date & Time
                                </label>
                                <input
                                  type="datetime-local"
                                  required
                                  value={liveCheckForm.scheduledAt}
                                  onChange={(e) => setLiveCheckForm(prev => ({ ...prev, scheduledAt: e.target.value }))}
                                  className="w-full px-3 py-1.5 rounded-lg bg-[#0d1428] border border-[#2b3a67] text-xs text-white focus:outline-none focus:border-amber-400"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                                  Meeting Link (Google Meet / Zoom / Teams)
                                </label>
                                <input
                                  type="url"
                                  required
                                  placeholder="https://meet.google.com/..."
                                  value={liveCheckForm.meetingUrl}
                                  onChange={(e) => setLiveCheckForm(prev => ({ ...prev, meetingUrl: e.target.value }))}
                                  className="w-full px-3 py-1.5 rounded-lg bg-[#0d1428] border border-[#2b3a67] text-xs text-white focus:outline-none focus:border-amber-400"
                                />
                              </div>
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-400 mb-1">
                                Verification Focus / Officer Notes (Optional)
                              </label>
                              <input
                                type="text"
                                placeholder="e.g., 5-min check on Product Knowledge & customer escalation scenario"
                                value={liveCheckForm.notes}
                                onChange={(e) => setLiveCheckForm(prev => ({ ...prev, notes: e.target.value }))}
                                className="w-full px-3 py-1.5 rounded-lg bg-[#0d1428] border border-[#2b3a67] text-xs text-white focus:outline-none focus:border-amber-400"
                              />
                            </div>
                            <div className="flex justify-end">
                              <button
                                type="submit"
                                disabled={isActionProcessing}
                                className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-white transition-all cursor-pointer disabled:opacity-50"
                              >
                                Confirm Live Check
                              </button>
                            </div>
                          </form>
                        )}

                        {/* Scheduled Live Check Status & Outcome Controls */}
                        {app.live_check_status === 'SCHEDULED' && !isAssigned && !isRejected && (
                          <div className="mt-3 p-3.5 rounded-xl bg-amber-950/20 border border-amber-500/30 space-y-2.5">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                              <div className="space-y-0.5">
                                <span className="font-semibold text-amber-300 flex items-center gap-1.5">
                                  <Video className="w-3.5 h-3.5" />
                                  Live Check Scheduled:{' '}
                                  {app.live_check_scheduled_at ? new Date(app.live_check_scheduled_at).toLocaleString() : 'TBD'}
                                </span>
                                {app.live_check_notes && (
                                  <p className="text-slate-300 text-[11px]">Focus: {app.live_check_notes}</p>
                                )}
                              </div>
                              {app.live_check_meeting_url && (
                                <a
                                  href={app.live_check_meeting_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="px-3 py-1.5 rounded-lg bg-[#15203d] text-indigo-300 hover:text-white border border-[#2b3a67] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                                >
                                  <span>Join Meeting</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2 border-t border-amber-500/20">
                              <input
                                type="text"
                                placeholder="Optional verification outcome notes..."
                                value={liveCheckOutcomeNotes[app.application_id] || ''}
                                onChange={(e) =>
                                  setLiveCheckOutcomeNotes(prev => ({ ...prev, [app.application_id]: e.target.value }))
                                }
                                className="flex-1 px-3 py-1.5 rounded-lg bg-[#070b14] border border-[#2b3a67] text-xs text-white focus:outline-none focus:border-amber-400"
                              />
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  disabled={isActionProcessing}
                                  onClick={() => handleCompleteLiveCheck(app.application_id, 'PASSED')}
                                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer disabled:opacity-50"
                                >
                                  Pass Live Check
                                </button>
                                <button
                                  type="button"
                                  disabled={isActionProcessing}
                                  onClick={() => handleCompleteLiveCheck(app.application_id, 'FAILED')}
                                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-700 hover:bg-rose-600 text-white cursor-pointer disabled:opacity-50"
                                >
                                  Fail &amp; Reject
                                </button>
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Candidate Notes */}
                        {app.notes && (
                          <div className="mt-3 p-3 rounded-lg bg-[#070b14] border border-[#1b2542] text-xs text-slate-300">
                            <span className="font-semibold text-slate-400 block mb-0.5">Applicant Note:</span>
                            &ldquo;{app.notes}&rdquo;
                          </div>
                        )}

                        {/* Deterministic Prerequisites Breakdown */}
                        <div className="mt-3 pt-3 border-t border-[#1b2542] grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                          <div className="p-2.5 rounded-xl bg-[#070b14] border border-[#1b2542]">
                            <span className="text-[10px] text-slate-400 block font-medium">Stage 1 Gate</span>
                            <div className="flex items-center gap-1 mt-0.5">
                              {app.meets_prerequisites ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                              )}
                              <span className={`font-semibold ${app.meets_prerequisites ? 'text-emerald-300' : 'text-rose-300'}`}>
                                {app.meets_prerequisites ? 'Eligible' : 'Ineligible'}
                              </span>
                            </div>
                          </div>

                          <div className="p-2.5 rounded-xl bg-[#070b14] border border-[#1b2542]">
                            <span className="text-[10px] text-slate-400 block font-medium">Verified Experience</span>
                            <div className="flex items-center gap-1 mt-0.5">
                              {app.prerequisites?.exp_met ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                              )}
                              <span className="font-semibold text-white">{app.experience_months} mos</span>
                            </div>
                          </div>

                          <div className="p-2.5 rounded-xl bg-[#070b14] border border-[#1b2542]">
                            <span className="text-[10px] text-slate-400 block font-medium">Certifications</span>
                            <div className="flex items-center gap-1 mt-0.5">
                              {app.prerequisites?.cert_met ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                              )}
                              <span className="font-semibold text-white truncate" title={`${app.certifications?.length || 0} verified`}>
                                {app.certifications?.length ? `${app.certifications.length} verified` : 'None required'}
                              </span>
                            </div>
                          </div>

                          <div className="p-2.5 rounded-xl bg-[#070b14] border border-[#1b2542]">
                            <span className="text-[10px] text-slate-400 block font-medium">Assessment Score</span>
                            <div className="flex items-center gap-1 mt-0.5">
                              {app.prerequisites?.assessment_met ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                              )}
                              <span className="font-semibold text-white">
                                {app.latest_score !== null && app.latest_score !== undefined ? `${app.latest_score}%` : 'Not assessed'}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Stage 1 Ineligible Notice — Explains exact unmet requirements & blocks formal assignment */}
                        {!app.meets_prerequisites && (
                          <div className="mt-3 p-3.5 rounded-xl bg-rose-950/25 border border-rose-500/35 text-slate-200 space-y-2">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-2 text-xs">
                                <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                                <span className="font-bold text-white">
                                  Formal Assignment Blocked — Unmet Mandatory Requirements
                                </span>
                              </div>
                              <span className="text-[10px] px-2 py-0.5 rounded font-semibold bg-rose-950/70 text-rose-300 border border-rose-500/40 shrink-0">
                                Stage 1 Failed &bull; Stage 2 Bypassed
                              </span>
                            </div>
                            {Array.isArray(app.unmet_requirements) && app.unmet_requirements.length > 0 ? (
                              <ul className="list-disc pl-6 space-y-0.5 text-[11px] text-rose-200/90">
                                {app.unmet_requirements.map((req, idx) => (
                                  <li key={idx}>{req}</li>
                                ))}
                              </ul>
                            ) : (
                              <p className="text-[11px] text-slate-300">
                                Applicant must satisfy all verified experience, certification, and assessment thresholds before formal assignment.
                              </p>
                            )}
                            <p className="text-[10px] text-slate-400">
                              You may place this applicant under review or provisionally shortlist them while requirements remain outstanding, but formal assignment cannot proceed until Stage 1 passes.
                            </p>
                          </div>
                        )}

                        {/* Stage 2 Task Suitability Score (Advisory ML Scoring) */}
                        {app.meets_prerequisites && app.suitability_score !== null && app.suitability_score !== undefined && (
                          <div className="mt-3 p-3.5 rounded-xl bg-[#070b14] border border-indigo-500/30 flex flex-col gap-2.5">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-300 uppercase tracking-wide">
                                  <BrainCircuit className="w-3.5 h-3.5 text-indigo-400" />
                                  Stage 2 Advisory Fit
                                </span>
                                {app.eligible_rank && (
                                  <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-indigo-600 text-white shadow-xs">
                                    #{app.eligible_rank} Rank
                                  </span>
                                )}
                                <span className="text-[10px] px-1.5 py-0.5 rounded font-semibold bg-indigo-950 text-indigo-300 border border-indigo-500/30">
                                  Advisory
                                </span>
                                <span className="text-[10px] px-1.5 py-0.5 rounded font-mono text-indigo-300 bg-[#12192e] border border-[#2b3a67]">
                                  Model v3.0.0
                                </span>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <div className={`px-2.5 py-1 rounded-xl text-xs font-bold border flex items-center gap-1.5 shadow-xs ${
                                  app.advisory_tier === 'Strong Fit' || app.advisory_tier_code === 'strong'
                                    ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40'
                                    : app.advisory_tier === 'Moderate Fit' || app.advisory_tier_code === 'moderate'
                                    ? 'bg-blue-950/70 text-blue-300 border-blue-500/40'
                                    : 'bg-amber-950/70 text-amber-300 border-amber-500/40'
                                }`}>
                                  <span className={`w-2 h-2 rounded-full ${
                                    app.advisory_tier === 'Strong Fit' || app.advisory_tier_code === 'strong'
                                      ? 'bg-emerald-400'
                                      : app.advisory_tier === 'Moderate Fit' || app.advisory_tier_code === 'moderate'
                                      ? 'bg-blue-400'
                                      : 'bg-amber-400'
                                  }`} />
                                  <span>{app.advisory_tier || app.suitability_label} ({app.suitability_percent}%)</span>
                                </div>
                              </div>
                            </div>

                            {/* Plain Language Grounded Explanation */}
                            <p className="text-xs text-slate-300 leading-relaxed">
                              Your task suitability estimate is based on the applicant's demonstrated competencies against this task's requirements, verified experience and task difficulty.
                            </p>

                            <p className="text-[11px] text-slate-400 leading-relaxed">
                              Fit Probability: <strong className="text-white">{app.suitability_percent}%</strong> &bull; Advisory Threshold: <strong className="text-white">&tau; = {app.applied_threshold || '0.60'}</strong> &bull; Pipeline: <span className="font-mono text-indigo-300 text-[10px]">{app.model_traceability?.model_name || 'VerifyMesh_Stage2_Suitability_Pipeline_v3'}</span>
                            </p>

                            {/* Factor Explanations */}
                            {Array.isArray(app.contributing_factors) && app.contributing_factors.length > 0 && (
                              <div className="space-y-1 pt-0.5">
                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                                  Contributing Model Factors:
                                </span>
                                <div className="flex flex-wrap gap-1.5">
                                  {app.contributing_factors.map((factor, fIdx) => (
                                    <span
                                      key={fIdx}
                                      className={`inline-flex items-center text-[10px] px-2 py-0.5 rounded-md font-medium border ${
                                        factor.direction === 'positive'
                                          ? 'bg-emerald-950/60 text-emerald-300 border-emerald-500/40'
                                          : factor.direction === 'negative'
                                          ? 'bg-rose-950/60 text-rose-300 border-rose-500/40'
                                          : 'bg-[#12192e] text-slate-300 border-[#2b3a67]'
                                      }`}
                                      title={factor.summary}
                                    >
                                      {factor.label}: {factor.value > 0 && factor.unit === 'pts' ? `+${factor.value}` : factor.value} {factor.unit}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Expandable Task-Specific Competency Breakdown */}
                            <div className="pt-1.5 border-t border-[#1b2542]/70">
                              <button
                                type="button"
                                onClick={() => toggleCompetencyBreakdown(app.application_id)}
                                className="w-full flex items-center justify-between text-xs font-semibold text-indigo-300 hover:text-white p-2 rounded-lg bg-[#0d1428] hover:bg-[#12192e] border border-[#1b2542] transition-all cursor-pointer"
                              >
                                <span className="flex items-center gap-1.5">
                                  <Info className="w-3.5 h-3.5 text-indigo-400" />
                                  <span>View Task-Specific Competency Breakdown</span>
                                </span>
                                {expandedCompetencies[app.application_id] ? (
                                  <ChevronUp className="w-4 h-4 text-indigo-400" />
                                ) : (
                                  <ChevronDown className="w-4 h-4 text-slate-400" />
                                )}
                              </button>

                              {expandedCompetencies[app.application_id] && (
                                <div className="mt-2.5 overflow-hidden rounded-xl border border-[#1b2542] bg-[#070b14] animate-in fade-in duration-150">
                                  <div className="overflow-x-auto">
                                    <table className="w-full text-left text-xs border-collapse">
                                      <thead>
                                        <tr className="border-b border-[#1b2542] bg-[#0d1428] text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                          <th className="py-2 px-3">Competency</th>
                                          <th className="py-2 px-3 text-center">Applicant Score</th>
                                          <th className="py-2 px-3 text-center">Required Minimum</th>
                                          <th className="py-2 px-3 text-center">Margin</th>
                                          <th className="py-2 px-3 text-right">Assessment Status</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-[#1b2542]/60 text-slate-300">
                                        {(() => {
                                          const rawList = app.competency_states 
                                            ? Object.values(app.competency_states) 
                                            : (app.topic_evaluations || []);
                                          
                                          const sortedList = [...rawList].sort((a, b) => {
                                            const aReq = a.mandatory || a.is_mandatory ? 1 : 0;
                                            const bReq = b.mandatory || b.is_mandatory ? 1 : 0;
                                            if (bReq !== aReq) return bReq - aReq;
                                            return (a.topic_id || 0) - (b.topic_id || 0);
                                          });

                                          if (sortedList.length === 0) {
                                            return (
                                              <tr>
                                                <td colSpan={5} className="py-3 px-3 text-center text-slate-500 italic">
                                                  No specific competency topics required for this task.
                                                </td>
                                              </tr>
                                            );
                                          }

                                          return sortedList.map((item, idx) => {
                                            const tName = item.topic_name || item.name || `Topic ${item.topic_id}`;
                                            const isMandatory = item.mandatory || item.is_mandatory;
                                            const scoreVal = item.score !== null && item.score !== undefined ? `${item.score}%` : 'Not Assessed';
                                            const reqScoreVal = (item.required_score ?? item.passing_threshold) 
                                              ? `${item.required_score ?? item.passing_threshold}%` 
                                              : 'Not Required';
                                            
                                            let marginDisplay = '—';
                                            let marginClass = 'text-slate-400';
                                            if (item.margin !== null && item.margin !== undefined) {
                                              const mVal = Number(item.margin);
                                              marginDisplay = `${mVal > 0 ? '+' : ''}${mVal.toFixed(1)} pts`;
                                              marginClass = mVal > 0 ? 'text-emerald-400 font-semibold' : mVal < 0 ? 'text-rose-400 font-semibold' : 'text-slate-300 font-semibold';
                                            }

                                            const stateVal = item.state || (
                                              item.status === 'Passed' ? 'ASSESSED_AND_PASSED' : 
                                              item.status === 'Failed' ? 'ASSESSED_AND_FAILED' : 
                                              (isMandatory ? 'NOT_ASSESSED' : 'NOT_REQUIRED')
                                            );

                                            let badgeStyle = 'bg-slate-900/70 text-slate-400 border-slate-700/50';
                                            let badgeText = 'Not Required';
                                            if (stateVal === 'ASSESSED_AND_PASSED') {
                                              badgeStyle = 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40';
                                              badgeText = 'Passed';
                                            } else if (stateVal === 'ASSESSED_AND_FAILED') {
                                              badgeStyle = 'bg-rose-950/70 text-rose-300 border-rose-500/40';
                                              badgeText = 'Failed';
                                            } else if (stateVal === 'NOT_ASSESSED') {
                                              badgeStyle = 'bg-amber-950/70 text-amber-300 border-amber-500/40';
                                              badgeText = 'Not Assessed';
                                            }

                                            return (
                                              <tr key={item.topic_id || idx} className="hover:bg-[#0c1427] transition-colors">
                                                <td className="py-2.5 px-3">
                                                  <div className="flex items-center gap-1.5">
                                                    <span className="font-semibold text-white">{tName}</span>
                                                    {isMandatory && (
                                                      <span className="text-[9px] px-1.5 py-0.2 rounded font-bold uppercase tracking-wider bg-indigo-950 text-indigo-300 border border-indigo-500/30">
                                                        Mandatory
                                                      </span>
                                                    )}
                                                  </div>
                                                </td>
                                                <td className="py-2.5 px-3 text-center font-mono font-medium text-slate-200">
                                                  {scoreVal}
                                                </td>
                                                <td className="py-2.5 px-3 text-center font-mono text-slate-400">
                                                  {reqScoreVal}
                                                </td>
                                                <td className={`py-2.5 px-3 text-center font-mono ${marginClass}`}>
                                                  {marginDisplay}
                                                </td>
                                                <td className="py-2.5 px-3 text-right">
                                                  <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-semibold border ${badgeStyle}`}>
                                                    {badgeText}
                                                  </span>
                                                </td>
                                              </tr>
                                            );
                                          });
                                        })()}
                                      </tbody>
                                    </table>
                                  </div>
                                </div>
                              )}
                            </div>

                            <p className="text-[10px] text-slate-500 italic pt-0.5">
                              {app.suitability_disclaimer || 'Advisory Task Suitability Score: Workforce Officer retains final assignment authority.'}
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  </div>
                </div>
                );
              })()}
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-[#1b2542] bg-[#0d1428] flex items-center justify-between">
              <span className="text-xs text-slate-400 font-medium">
                {taskApplicants.length} applicant{taskApplicants.length === 1 ? '' : 's'} on record
                {displayedApplicants.length !== taskApplicants.length
                  ? ` \u00b7 Showing ${displayedApplicants.length} matching filter`
                  : ''}
              </span>
              <button
                type="button"
                onClick={() => {
                  setIsApplicantsModalOpen(false);
                  setSelectedTaskForApplicants(null);
                  setTaskApplicants([]);
                  setApplicantSortBy('fit_desc');
                  setApplicantEligibilityFilter('ALL');
                  setHighlightedApplicantId(null);
                }}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#12192e] text-slate-300 hover:text-white border border-[#2b3a67] transition-all cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL: FORMAL TASK ASSIGNMENT CONFIRMATION SUMMARY */}
      {/* ========================================================= */}
      <AssignmentConfirmationModal
        isOpen={assignConfirmModal.isOpen}
        onClose={() =>
          setAssignConfirmModal({
            isOpen: false,
            applicant: null,
            error: null,
            unmetRequirements: [],
          })
        }
        applicant={assignConfirmModal.applicant}
        task={selectedTaskForApplicants}
        officer={user}
        onConfirm={handleConfirmAssignment}
        isSubmitting={isActionProcessing}
        serverError={assignConfirmModal.error}
        serverUnmetRequirements={assignConfirmModal.unmetRequirements}
      />

      {/* Account Security & My Active Sessions Modal */}
      {isMySessionsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
          <div className="w-full max-w-3xl max-h-[90vh] flex flex-col bg-[#0b1020] rounded-2xl border border-[#202e52] shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#1b2542] flex items-center justify-between bg-[#0d1428] shrink-0">
              <h3 className="text-sm font-bold font-sora text-white">Workforce Officer — Account Security &amp; Sessions</h3>
              <button
                type="button"
                onClick={() => setIsMySessionsOpen(false)}
                className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-[#151f38] cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-5">
              <ChangePasswordPanel />
              <ActiveSessionsPanel compact />
            </div>
          </div>
        </div>
      )}

      {/* Cancel Task Confirmation Modal */}
      {taskToCancel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-[#0b1020] rounded-2xl border border-amber-500/40 shadow-2xl p-6 space-y-4 text-[#e8ebf7]">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-950/60 border border-amber-500/40 text-amber-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold font-sora text-white">Cancel Task?</h3>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                  Are you sure you want to cancel <strong className="text-white">&ldquo;{taskToCancel.task_name}&rdquo;</strong>?
                  Existing applications and audit history will be preserved, and no new applications will be accepted.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setTaskToCancel(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#12192e] text-slate-300 hover:text-white border border-[#2b3a67] cursor-pointer"
              >
                Keep Task
              </button>
              <button
                type="button"
                onClick={() => handleToggleTaskStatus(taskToCancel, true)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-white cursor-pointer"
              >
                Confirm Cancel Task
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
