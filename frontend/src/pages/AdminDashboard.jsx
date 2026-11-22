import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, Link } from 'react-router-dom';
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
  Video
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BrandLogo } from '../components/auth/BrandLogo';
import { Button } from '../components/ui/Button';
import { Modal } from '../components/ui/Modal';
import { Alert } from '../components/ui/Alert';
import { adminService } from '../services/adminService';
import { ActiveSessionsPanel } from '../components/common/ActiveSessionsPanel';
import { ChangePasswordPanel } from '../components/common/ChangePasswordPanel';

export const AdminDashboard = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  // Navigation tab
  const [activeTab, setActiveTab] = useState('overview');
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
  const [assignWarningModal, setAssignWarningModal] = useState({
    isOpen: false,
    applicant: null,
    overrideReason: '',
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

  const toggleCompetencyBreakdown = (appId) => {
    setExpandedCompetencies(prev => ({ ...prev, [appId]: !prev[appId] }));
  };

  // Fetch all initial data
  const fetchData = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [overviewRes, agentsRes, tasksRes, metaRes, assessmentsRes, reviewsRes, verifsRes, retakesRes] = await Promise.all([
        adminService.getOverview().catch(() => null),
        adminService.getAgents().catch(() => null),
        adminService.getTasks().catch(() => null),
        adminService.getTaskMetadata().catch(() => null),
        adminService.getAssessments().catch(() => null),
        adminService.getReviews().catch(() => null),
        adminService.getPendingVerifications().catch(() => null),
        adminService.getRetakeRequests().catch(() => null)
      ]);

      if (overviewRes?.data) setOverviewData(overviewRes.data);
      if (agentsRes?.data) setAgentsList(agentsRes.data);
      if (tasksRes?.data) setTasksList(tasksRes.data);
      if (metaRes?.data) setTaskMetadata(metaRes.data);
      if (assessmentsRes?.data) setAssessmentsList(assessmentsRes.data);
      if (reviewsRes?.data) setReviewsList(reviewsRes.data);
      if (verifsRes?.data) setVerificationsData(verifsRes.data);
      if (retakesRes?.data) setRetakeRequests(retakesRes.data);
    } catch (err) {
      setError('Failed to load dashboard data. Please check connection and server status.');
    } finally {
      setIsLoading(false);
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

  const handleAssignTask = async (applicationId, overrideReason = null) => {
    const applicant = taskApplicants.find(a => a.application_id === applicationId);
    const appliedThreshold = applicant?.applied_threshold ?? applicant?.advisory_threshold ?? 0.60;
    const isBelowThreshold = applicant?.suitability_score !== null && applicant?.suitability_score !== undefined && applicant?.suitability_score < appliedThreshold;

    if (isBelowThreshold && !overrideReason) {
      setAssignWarningModal({
        isOpen: true,
        applicant,
        overrideReason: '',
      });
      return;
    }

    setIsActionProcessing(true);
    try {
      const payload = overrideReason ? { override_reason: overrideReason } : {};
      const res = await adminService.assignTaskApplication(applicationId, payload);
      if (res?.success) {
        showToast(overrideReason ? 'Task assigned with administrative override logged.' : 'Task successfully assigned to applicant!');
        setAssignWarningModal({ isOpen: false, applicant: null, overrideReason: '' });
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
      showToast(err?.response?.data?.error || err.message || 'Failed to assign task.');
    } finally {
      setIsActionProcessing(false);
    }
  };

  const handleUnassignTask = async (applicationId) => {
    setIsActionProcessing(true);
    try {
      const res = await adminService.unassignTaskApplication(applicationId, 'Authorised reassignment by Workforce Officer');
      if (res?.success) {
        showToast('Assignment cancelled. Position reopened.');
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
      showToast(err?.response?.data?.error || err.message || 'Failed to cancel assignment.');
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
        (agentCompFilter === 'UNASSESSED' ? !agent.predicted_competency :
         agentCompFilter === 'ELIGIBLE' ? ['ELIGIBLE', 'COMPETENT', 'ADVANCED', 'Eligible', 'Competent', 'Advanced'].includes(agent.predicted_competency) :
         agentCompFilter === 'NOT_ELIGIBLE' ? ['NOT_ELIGIBLE', 'NEEDS_IMPROVEMENT', 'BASIC', 'Not Eligible', 'Needs Improvement', 'Ineligible'].includes(agent.predicted_competency) :
         agent.predicted_competency === agentCompFilter);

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
              { id: 'reviews', label: 'Eligibility Reviews', icon: ShieldCheck, count: pendingReviewsCount, isAmber: true },
              { id: 'verifications', label: 'Verifications', icon: Award, count: pendingVerificationsCount, isAmber: true }
            ].map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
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
                            onClick={() => setActiveTab('verifications')}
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
                          onClick={() => setActiveTab('tasks')}
                          className="text-[10px] font-semibold text-indigo-400 hover:text-indigo-300 underline cursor-pointer"
                        >
                          Manage &rarr;
                        </button>
                      </div>
                      <p className="text-[11px] text-indigo-300 font-medium">
                        of {totalTasks} total tasks
                      </p>
                    </div>

                    {/* KPI 5: Applications Under Review */}
                    <div className="bg-[#0b1020] rounded-2xl p-4 sm:p-5 border border-[#1b2542] shadow-lg hover:border-[#2b3a67] transition-all flex flex-col justify-between">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Candidate Reviews</span>
                        <div className="w-7 h-7 rounded-lg bg-purple-950/70 text-purple-400 border border-purple-500/30 flex items-center justify-center">
                          <ShieldCheck className="w-3.5 h-3.5" />
                        </div>
                      </div>
                      <div className="my-2 flex items-baseline justify-between">
                        <p className="text-2xl font-bold font-sora text-white">{pendingReviewsCount}</p>
                        {pendingReviewsCount > 0 && (
                          <button
                            type="button"
                            onClick={() => setActiveTab('reviews')}
                            className="text-[10px] font-semibold text-purple-400 hover:text-purple-300 underline cursor-pointer"
                          >
                            Evaluate &rarr;
                          </button>
                        )}
                      </div>
                      <p className="text-[11px] text-purple-300 font-medium">
                        Stage 1 eligible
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
                        {pendingVerificationsCount + pendingReviewsCount} Total Pending Items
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
                          onClick={() => setActiveTab('verifications')}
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
                          onClick={() => setActiveTab('verifications')}
                          className="mt-4 w-full py-2 px-3 rounded-lg text-xs font-semibold bg-[#15203d] text-indigo-300 hover:text-white hover:bg-indigo-900/40 border border-[#2b3a67] transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <span>Open Experience Queue</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Queue Card 3: Candidate Applications */}
                      <div className="bg-[#0e162e] rounded-xl p-4 border border-[#202e52] flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-200">Candidate Reviews</span>
                            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                              pendingReviewsCount > 0 
                                ? 'bg-purple-950/70 text-purple-300 border border-purple-500/40' 
                                : 'bg-emerald-950/70 text-emerald-300 border border-emerald-500/40'
                            }`}>
                              {pendingReviewsCount > 0 ? `${pendingReviewsCount} Under Review` : 'All Evaluated'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                            Applicants satisfying Stage 1 mandatory criteria awaiting final assignment decisions.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab('reviews')}
                          className="mt-4 w-full py-2 px-3 rounded-lg text-xs font-semibold bg-[#15203d] text-indigo-300 hover:text-white hover:bg-indigo-900/40 border border-[#2b3a67] transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <span>Evaluate Candidate Pool</span>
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
                          onClick={() => setActiveTab('verifications')}
                          className="text-xs font-semibold text-amber-400 hover:text-amber-300 hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          Verifications ({pendingVerificationsCount}) &rarr;
                        </button>
                        <span className="text-slate-600">&bull;</span>
                        <button
                          type="button"
                          onClick={() => setActiveTab('reviews')}
                          className="text-xs font-semibold text-purple-400 hover:text-purple-300 hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          Reviews ({pendingReviewsCount}) &rarr;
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
                                    onClick={() => setActiveTab('verifications')}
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
                                    onClick={() => setActiveTab('verifications')}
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
                            onClick={() => setActiveTab('verifications')}
                            className="mt-3 w-full py-1.5 px-3 rounded-lg text-xs font-semibold bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 border border-amber-500/30 transition-colors cursor-pointer"
                          >
                            Open Verifications Queue &rarr;
                          </button>
                        )}
                      </div>

                      {/* Sub-Queue 2: Pending Eligibility Evaluations */}
                      <div className="p-4 rounded-xl bg-[#0e1528] border border-[#1b2542] flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between mb-3">
                            <span className="text-xs font-bold text-slate-200 flex items-center gap-2">
                              <ShieldCheck className="w-4 h-4 text-purple-400" />
                              Pending Task Eligibility Reviews
                            </span>
                            <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-purple-950/70 text-purple-300 border border-purple-500/40">
                              {pendingReviewsCount}
                            </span>
                          </div>

                          {pendingReviewsCount > 0 ? (
                            <div className="space-y-2 text-xs">
                              {reviewsList?.filter((r) => r.review_status === 'PENDING').slice(0, 4).map((r) => (
                                <div key={r.evaluation_id} className="p-2.5 rounded-lg bg-[#080d1a] border border-[#1b2542] flex items-center justify-between">
                                  <div>
                                    <span className="font-semibold text-white">{r.agent_name}</span>
                                    <span className="block text-[11px] text-slate-400">{r.task_title} &bull; Score: {r.assessment_score ? `${r.assessment_score}%` : 'N/A'}</span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setActiveTab('reviews')}
                                    className="text-[11px] font-semibold text-purple-400 hover:text-purple-300 underline cursor-pointer"
                                  >
                                    Evaluate &rarr;
                                  </button>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="py-6 text-center">
                              <CheckCircle2 className="w-6 h-6 text-emerald-400 mx-auto mb-1.5" />
                              <p className="text-xs text-slate-400">All candidate eligibility reviews have been processed.</p>
                            </div>
                          )}
                        </div>

                        {pendingReviewsCount > 0 && (
                          <button
                            type="button"
                            onClick={() => setActiveTab('reviews')}
                            className="mt-3 w-full py-1.5 px-3 rounded-lg text-xs font-semibold bg-purple-500/10 text-purple-300 hover:bg-purple-500/20 border border-purple-500/30 transition-colors cursor-pointer"
                          >
                            Open Eligibility Reviews Queue &rarr;
                          </button>
                        )}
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
                        <option value="ALL">All Competencies</option>
                        <option value="ELIGIBLE">Eligible / Advanced</option>
                        <option value="NOT_ELIGIBLE">Not Eligible / Basic</option>
                        <option value="UNASSESSED">Unassessed</option>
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
                              <th className="py-3 px-4 font-semibold">Contact &amp; Education</th>
                              <th className="py-3 px-4 font-semibold">Verified Credentials</th>
                              <th className="py-3 px-4 font-semibold">Status &amp; Availability</th>
                              <th className="py-3 px-4 font-semibold">Latest Assessment</th>
                              <th className="py-3 px-4 font-semibold">Competency Fit</th>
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

                                  {/* Contact & Education */}
                                  <td className="py-3.5 px-4">
                                    <p className="text-xs text-slate-200">{ag.phone || 'No phone recorded'}</p>
                                    <p className="text-[11px] text-slate-400 truncate max-w-[200px] mt-0.5" title={ag.education}>
                                      {ag.education || 'Self-declared background'}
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
                                      {ag.experience_months || 0} months tenure
                                    </p>
                                  </td>

                                  {/* Status & Availability */}
                                  <td className="py-3.5 px-4">
                                    <div className="space-y-1">
                                      <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                        ag.status === 'ACTIVE'
                                          ? 'bg-emerald-950/60 text-emerald-300 border-emerald-500/40'
                                          : 'bg-slate-900/60 text-slate-400 border-slate-700/50'
                                      }`}>
                                        {ag.status || 'ACTIVE'}
                                      </span>
                                      <span className="block text-[10px] text-slate-400">
                                        {ag.availability_status || 'AVAILABLE'}
                                      </span>
                                    </div>
                                  </td>

                                  {/* Latest Assessment */}
                                  <td className="py-3.5 px-4">
                                    {ag.assessment_score != null ? (
                                      <div>
                                        <div className="flex items-center gap-1.5">
                                          <span className="font-semibold text-white">{ag.assessment_score}%</span>
                                          {ag.assessment_score >= 70 ? (
                                            <span className="text-[9px] font-semibold text-emerald-400 bg-emerald-950/70 px-1.5 py-0.2 rounded border border-emerald-500/30">
                                              Passed
                                            </span>
                                          ) : (
                                            <span className="text-[9px] font-semibold text-rose-400 bg-rose-950/70 px-1.5 py-0.2 rounded border border-rose-500/30">
                                              Failed
                                            </span>
                                          )}
                                        </div>
                                        <span className="text-[10px] text-slate-400 block mt-0.5">
                                          Attempt #{ag.attempt_number} ({ag.total_attempts} total)
                                        </span>
                                      </div>
                                    ) : (
                                      <span className="text-[11px] text-slate-500 italic">Unassessed</span>
                                    )}
                                  </td>

                                  {/* Competency Classification */}
                                  <td className="py-3.5 px-4">
                                    {ag.predicted_competency ? (
                                      <div className="space-y-0.5">
                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${getCompetencyBadgeStyle(ag.predicted_competency)}`}>
                                          {ag.predicted_competency}
                                        </span>
                                        {ag.confidence_percent && (
                                          <p className="text-[10px] text-slate-400 font-mono mt-0.5">
                                            {ag.confidence_percent}% confidence
                                          </p>
                                        )}
                                      </div>
                                    ) : (
                                      <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-900/60 text-slate-400 border border-slate-700/50">
                                        Pending Assessment
                                      </span>
                                    )}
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
                                <span className="inline-block text-[10px] font-semibold text-indigo-400 uppercase tracking-wider mb-1">
                                  {t.category_name || 'General Category'}
                                </span>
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
                                {t.payment_type === 'Hourly' ? (
                                  t.hourly_rate_min != null
                                    ? `${t.currency || 'KES'} ${Number(t.hourly_rate_min).toLocaleString()}${t.hourly_rate_max ? `–${Number(t.hourly_rate_max).toLocaleString()}` : ''} / hour`
                                    : 'Hourly'
                                ) : (
                                  t.fixed_budget != null
                                    ? `${t.currency || 'KES'} ${Number(t.fixed_budget).toLocaleString()} total budget`
                                    : 'Fixed Budget'
                                )}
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
                                    title={topicList.map(top => `${top.topic_name} — Required`).join(', ')}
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
                                onClick={() => openApplicantsModal(t)}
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
              {/* TAB 5: ELIGIBILITY REVIEWS */}
              {/* ========================================================= */}
              {activeTab === 'reviews' && (
                <div className="space-y-6">
                  {/* Header Title */}
                  <div className="bg-[#0b1020] rounded-2xl p-6 sm:p-7 border border-[#1b2542] shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <span className="text-[11px] font-bold text-indigo-400 tracking-wider uppercase block">
                        HUMAN-IN-THE-LOOP ALLOCATION
                      </span>
                      <h1 className="text-2xl sm:text-3xl font-bold font-sora text-white mt-1 tracking-tight">
                        Eligibility Reviews
                      </h1>
                      <p className="text-xs sm:text-sm text-slate-400 mt-1">
                        Oversee binary gatekeeper predictions (Eligible / Not Eligible) and multi-criteria rule compliance for task eligibility.
                      </p>
                    </div>
                    <div className="text-xs text-slate-300 bg-[#0d1428] px-3.5 py-2 rounded-xl border border-[#1e2a4a] self-start sm:self-auto font-medium">
                      Showing <strong className="text-white font-mono">{filteredReviews.length}</strong> review records
                    </div>
                  </div>

                  {/* Conceptual Distinction Banner */}
                  <div className="p-4 rounded-2xl bg-amber-950/30 border border-amber-500/40 text-xs sm:text-sm text-amber-200 flex items-start gap-3 shadow-md">
                    <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold text-amber-300 font-sora">
                        Operational Rule: AI Competency Prediction &ne; Final Task Eligibility
                      </p>
                      <p className="text-xs text-amber-200/90 mt-1 leading-relaxed">
                        The <strong>AI Predicted Competency</strong> reflects general test and experience performance. 
                        <strong> Task Eligibility</strong> evaluates compliance with mandatory criteria for a specific role (such as minimum required months or required certifications). 
                        An agent can be Competent in general, yet require Review for roles requiring higher experience.
                      </p>
                    </div>
                  </div>

                  {/* Filters */}
                  <div className="bg-[#0b1020] rounded-2xl p-4 sm:p-5 border border-[#1b2542] shadow-xl flex flex-wrap gap-3 items-center justify-between">
                    <div className="flex items-center gap-3">
                      <label className="text-xs font-semibold text-slate-400">Review Status:</label>
                      <select
                        value={reviewStatusFilter}
                        onChange={(e) => setReviewStatusFilter(e.target.value)}
                        className="px-3 py-2 rounded-xl bg-[#0d1428] border border-[#1e2a4a] text-xs font-medium text-slate-300 focus:outline-none focus:border-indigo-500 transition-all cursor-pointer"
                      >
                        <option value="ALL">All Review Statuses</option>
                        <option value="PENDING">Pending Action</option>
                        <option value="APPROVED">Approved</option>
                        <option value="REJECTED">Rejected</option>
                        <option value="NOT_REQUIRED">Not Required</option>
                      </select>
                    </div>

                    <div className="flex items-center gap-3">
                      <label className="text-xs font-semibold text-slate-400">Eligibility Status:</label>
                      <select
                        value={reviewEligibilityFilter}
                        onChange={(e) => setReviewEligibilityFilter(e.target.value)}
                        className="px-3 py-2 rounded-xl bg-[#0d1428] border border-[#1e2a4a] text-xs font-medium text-slate-300 focus:outline-none focus:border-indigo-500 transition-all cursor-pointer"
                      >
                        <option value="ALL">All Eligibility Outcomes</option>
                        <option value="ELIGIBLE">Eligible</option>
                        <option value="PENDING_REVIEW">Pending Review</option>
                        <option value="NOT_ELIGIBLE">Not Eligible</option>
                      </select>
                    </div>
                  </div>

                  {/* Reviews Table / Honest Empty State */}
                  <div className="bg-[#0b1020] rounded-2xl border border-[#1b2542] shadow-xl overflow-hidden">
                    {filteredReviews.length > 0 ? (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs sm:text-sm">
                          <thead>
                            <tr className="bg-[#080d1a] border-b border-[#1b2542] text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                              <th className="py-3.5 px-4 font-semibold">Evaluation ID</th>
                              <th className="py-3.5 px-4 font-semibold">Candidate</th>
                              <th className="py-3.5 px-4 font-semibold">Target Task</th>
                              <th className="py-3.5 px-4 font-semibold">AI Prediction</th>
                              <th className="py-3.5 px-4 font-semibold">Eligibility Status</th>
                              <th className="py-3.5 px-4 font-semibold">Review Status</th>
                              <th className="py-3.5 px-4 font-semibold">Evaluated Date</th>
                              <th className="py-3.5 px-4 font-semibold text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#1b2542]/60 text-slate-300">
                            {filteredReviews.map((rev) => {
                              const candidateInitials = rev.agent_name
                                ? rev.agent_name.split(' ').filter(Boolean).map(n => n[0]).join('').substring(0, 2).toUpperCase()
                                : 'AG';

                              return (
                                <tr key={rev.evaluation_id} className="hover:bg-[#121a36]/40 transition-colors">
                                  <td className="py-3.5 px-4 font-mono text-xs text-slate-500">
                                    #{rev.evaluation_id}
                                  </td>
                                  <td className="py-3.5 px-4">
                                    <div className="flex items-center gap-2.5">
                                      <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-500 to-purple-600 text-white font-bold text-[10px] flex items-center justify-center shrink-0">
                                        {candidateInitials}
                                      </div>
                                      <div>
                                        <p className="font-semibold text-white leading-tight">{rev.agent_name}</p>
                                        <p className="text-xs text-slate-400 font-normal">{rev.agent_email}</p>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="py-3.5 px-4">
                                    <p className="font-semibold text-white">{rev.task_name}</p>
                                    <span className="text-[10px] text-slate-500 font-mono">Task #{rev.task_id}</span>
                                  </td>
                                  <td className="py-3.5 px-4">
                                    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${getCompetencyBadgeStyle(rev.predicted_competency)}`}>
                                      {rev.predicted_competency || '—'}
                                    </span>
                                  </td>
                                  <td className="py-3.5 px-4">
                                    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${
                                      rev.eligibility_status === 'ELIGIBLE' 
                                        ? 'bg-emerald-950/60 text-emerald-400 border-emerald-500/40'
                                        : rev.eligibility_status === 'PENDING_REVIEW'
                                        ? 'bg-amber-950/60 text-amber-300 border-amber-500/40'
                                        : 'bg-rose-950/60 text-rose-400 border-rose-500/40'
                                    }`}>
                                      {rev.eligibility_status}
                                    </span>
                                  </td>
                                  <td className="py-3.5 px-4">
                                    <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${getReviewStatusBadgeStyle(rev.review_status)}`}>
                                      {rev.review_status}
                                    </span>
                                  </td>
                                  <td className="py-3.5 px-4 text-xs text-slate-400">
                                    {rev.evaluated_at ? new Date(rev.evaluated_at).toLocaleString() : '—'}
                                  </td>
                                  <td className="py-3.5 px-4 text-right">
                                    <button
                                      type="button"
                                      onClick={() => openReviewDetailModal(rev)}
                                      className="px-3 py-1.5 rounded-xl bg-[#151f38] hover:bg-[#1c294d] text-indigo-300 hover:text-white border border-[#23315c] text-xs font-semibold cursor-pointer transition-all"
                                    >
                                      Inspect Review
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="p-12 text-center">
                        <ShieldCheck className="w-8 h-8 text-slate-600 mx-auto mb-2" />
                        <p className="text-base font-bold font-sora text-white">No eligibility reviews recorded</p>
                        <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-md mx-auto">
                          There are currently no eligibility review records in the database. 
                          Reviews are generated when agents submit assessments against tasks where rules require human verification.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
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
                              <tr key={c.agent_cert_id} className="hover:bg-[#121a36]/40 transition-colors">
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
      {isAgentModalOpen && selectedAgent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
          <div
            className="w-full max-w-3xl max-h-[90vh] bg-[#0b1020] rounded-2xl shadow-2xl border border-[#202e52] flex flex-col overflow-hidden transition-all text-[#e8ebf7]"
            role="dialog"
            aria-modal="true"
          >
            {/* Header */}
            <div className="p-5 sm:p-6 border-b border-[#1b2542] flex items-center justify-between bg-[#0d1428]">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 text-white font-bold text-sm flex items-center justify-center shrink-0 shadow-md">
                  {selectedAgent.full_name
                    ? selectedAgent.full_name.split(' ').filter(Boolean).map(n => n[0]).join('').substring(0, 2).toUpperCase()
                    : 'AG'}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold font-sora text-white">{selectedAgent.full_name}</h3>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                      selectedAgent.status === 'ACTIVE'
                        ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40'
                        : 'bg-slate-900/70 text-slate-400 border-slate-700/50'
                    }`}>
                      {selectedAgent.status || 'ACTIVE'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">{selectedAgent.email} &bull; Agent ID: #{selectedAgent.agent_id}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsAgentModalOpen(false);
                  setSelectedAgent(null);
                  setSelectedAgentProfile(null);
                }}
                className="text-slate-400 hover:text-white p-2 rounded-xl hover:bg-[#151f38] transition-colors cursor-pointer"
                aria-label="Close dialog"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Tabs Bar */}
            <div className="px-6 pt-2 border-b border-[#1b2542] flex items-center gap-2 bg-[#0d1428]/60 text-xs overflow-x-auto">
              {[
                { id: 'overview', label: 'Overview & Contact' },
                { 
                  id: 'experience', 
                  label: 'Verified Experience', 
                  count: selectedAgentProfile?.verified_experience?.verified_entries_count ?? selectedAgent?.verified_experiences_count ?? 0 
                },
                { 
                  id: 'certifications', 
                  label: 'Certifications', 
                  count: selectedAgentProfile?.verified_certifications?.verified_entries_count ?? selectedAgent?.verified_certifications_count ?? 0 
                },
                { id: 'assessments', label: 'Assessments & ML Fit' }
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setAgentModalTab(tab.id)}
                  className={`pb-2.5 pt-1.5 px-3 font-semibold transition-all cursor-pointer border-b-2 flex items-center gap-1.5 whitespace-nowrap ${
                    agentModalTab === tab.id
                      ? 'border-indigo-500 text-indigo-400'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.count !== undefined && (
                    <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-[#15203d] text-slate-300 border border-[#2b3a67]">
                      {tab.count}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-5 text-xs text-slate-300 flex-1">
              {isLoadingAgentProfile ? (
                <div className="py-12 text-center">
                  <div className="w-7 h-7 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin mx-auto mb-2.5" />
                  <p className="text-xs text-slate-400">Loading agent dossier and credential records...</p>
                </div>
              ) : (
                <>
                  {/* TAB 1: OVERVIEW & CONTACT */}
                  {agentModalTab === 'overview' && (
                    <div className="space-y-4">
                      {/* 4 Quick Metrics */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="p-3 rounded-xl bg-[#0d1428] border border-[#1b2542]">
                          <span className="text-[10px] text-slate-400 block uppercase font-bold">Status</span>
                          <span className="font-semibold text-white mt-0.5 block">{selectedAgent.status || 'ACTIVE'}</span>
                        </div>
                        <div className="p-3 rounded-xl bg-[#0d1428] border border-[#1b2542]">
                          <span className="text-[10px] text-slate-400 block uppercase font-bold">Availability</span>
                          <span className="font-semibold text-white mt-0.5 block">{selectedAgent.availability_status || 'AVAILABLE'}</span>
                        </div>
                        <div className="p-3 rounded-xl bg-[#0d1428] border border-[#1b2542]">
                          <span className="text-[10px] text-slate-400 block uppercase font-bold">Tenure Months</span>
                          <span className="font-semibold text-white mt-0.5 block">{selectedAgent.experience_months || 0} months</span>
                        </div>
                        <div className="p-3 rounded-xl bg-[#0d1428] border border-[#1b2542]">
                          <span className="text-[10px] text-slate-400 block uppercase font-bold">Assessments</span>
                          <span className="font-semibold text-white mt-0.5 block">{selectedAgent.total_attempts || 0} total</span>
                        </div>
                      </div>

                      {/* Contact & Location Details */}
                      <div className="p-4 rounded-xl bg-[#0d1428] border border-[#1b2542] space-y-3">
                        <h4 className="text-xs font-bold font-sora text-white uppercase tracking-wider">Contact Information</h4>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <span className="text-[10px] text-slate-400 block font-semibold">Email Address</span>
                            <span className="text-xs text-white">{selectedAgent.email}</span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 block font-semibold">Phone Number</span>
                            <span className="text-xs text-white">{selectedAgentProfile?.phone || selectedAgent.phone || 'None recorded'}</span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 block font-semibold">Location</span>
                            <span className="text-xs text-white">{selectedAgentProfile?.location || 'Not specified'}</span>
                          </div>
                        </div>
                      </div>

                      {/* Bio & Professional Summary */}
                      <div className="p-4 rounded-xl bg-[#0d1428] border border-[#1b2542]">
                        <h4 className="text-xs font-bold font-sora text-white uppercase tracking-wider mb-1.5">Professional Background</h4>
                        <p className="text-xs text-slate-300 leading-relaxed">
                          {selectedAgentProfile?.bio || selectedAgent.education || 'No detailed background provided.'}
                        </p>
                      </div>

                      {/* Specialisations & Self-Declared Skills */}
                      <div className="p-4 rounded-xl bg-[#0d1428] border border-[#1b2542] space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-xs font-bold font-sora text-white uppercase tracking-wider">
                            Specialisations &amp; Declared Skills
                          </h4>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-950/50 text-amber-300 border border-amber-500/30 font-semibold">
                            Self-Declared (Separate from Assessed Competencies)
                          </span>
                        </div>
                        {selectedAgentProfile?.specialisations?.length > 0 && (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[11px] text-slate-400">Specialisations:</span>
                            {selectedAgentProfile.specialisations.map((cat) => (
                              <span key={cat.category_id} className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-indigo-950/60 text-indigo-300 border border-indigo-500/30">
                                {cat.category_name}
                              </span>
                            ))}
                          </div>
                        )}
                        {selectedAgentProfile?.declared_skills?.length > 0 ? (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {selectedAgentProfile.declared_skills.map((sk) => (
                              <span key={sk.skill_id} className="px-2 py-0.5 rounded-md text-[11px] bg-[#131d3b] text-slate-200 border border-[#24335c]">
                                {sk.skill_name} <span className="text-slate-400">({sk.proficiency_level})</span>
                              </span>
                            ))}
                          </div>
                        ) : (
                          <p className="text-[11px] text-slate-500">No skills declared on agent profile.</p>
                        )}
                      </div>

                      {/* Profile Readiness & Governance */}
                      {selectedAgentProfile?.readiness && (
                        <div className="p-4 rounded-xl bg-indigo-950/30 border border-indigo-500/30">
                          <div className="flex items-center justify-between mb-2">
                            <span className="text-xs font-bold text-indigo-300">Profile Readiness Score</span>
                            <span className="text-xs font-bold text-white">{selectedAgentProfile.readiness.readiness_percentage}% Complete</span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-[#12192e] overflow-hidden">
                            <div 
                              className="bg-indigo-500 h-full transition-all duration-500"
                              style={{ width: `${selectedAgentProfile.readiness.readiness_percentage}%` }}
                            />
                          </div>
                          <div className="grid grid-cols-3 gap-2 mt-3 text-[11px]">
                            <div className="flex items-center gap-1.5">
                              <span className={`w-1.5 h-1.5 rounded-full ${selectedAgentProfile.readiness.checks?.personal_info ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                              <span className="text-slate-400">Personal Info</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className={`w-1.5 h-1.5 rounded-full ${selectedAgentProfile.readiness.checks?.experience ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                              <span className="text-slate-400">Experience</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className={`w-1.5 h-1.5 rounded-full ${selectedAgentProfile.readiness.checks?.certifications ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                              <span className="text-slate-400">Certifications</span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* TAB 2: VERIFIED EXPERIENCE */}
                  {agentModalTab === 'experience' && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between pb-2">
                        <span className="text-xs font-bold text-white uppercase tracking-wider">
                          Work Experience Records ({selectedAgentProfile?.verified_experience?.verified_entries?.length || 0})
                        </span>
                        <span className="text-[11px] text-slate-400">
                          Total Verified: {selectedAgentProfile?.verified_experience?.total_verified_months || 0} months
                        </span>
                      </div>

                      {selectedAgentProfile?.verified_experience?.verified_entries?.length > 0 ? (
                        <div className="space-y-3">
                          {selectedAgentProfile.verified_experience.verified_entries.map((exp, idx) => (
                            <div key={exp.experience_id || idx} className="p-4 rounded-xl bg-[#0d1428] border border-[#1b2542] space-y-2">
                              <div className="flex items-start justify-between">
                                <div>
                                  <h4 className="text-sm font-bold text-white">{exp.job_title}</h4>
                                  <p className="text-xs text-indigo-400 font-medium">{exp.company} &bull; {exp.work_category}</p>
                                </div>
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                  exp.verification_status === 'VERIFIED'
                                    ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40'
                                    : 'bg-amber-950/70 text-amber-300 border-amber-500/40'
                                }`}>
                                  {exp.verification_status}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-400">
                                {exp.start_date} &rarr; {exp.is_current ? 'Present' : exp.end_date}
                              </p>
                              {exp.description && (
                                <p className="text-xs text-slate-300 leading-relaxed pt-1">
                                  {exp.description}
                                </p>
                              )}
                              {exp.supervisor_name && (
                                <div className="pt-2 border-t border-[#1b2542] text-[11px] text-slate-400 flex items-center gap-3">
                                  <span>Supervisor: <strong className="text-slate-300">{exp.supervisor_name}</strong></span>
                                  {exp.supervisor_email && <span>({exp.supervisor_email})</span>}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="py-10 text-center bg-[#0d1428] rounded-xl border border-[#1b2542]">
                          <Briefcase className="w-8 h-8 text-slate-600 mx-auto mb-2" />
                          <p className="text-xs font-semibold text-slate-300">No work experience records logged</p>
                          <p className="text-[11px] text-slate-500 mt-0.5">Candidate has not yet submitted employment tenure entries.</p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* TAB 3: CERTIFICATIONS */}
                  {agentModalTab === 'certifications' && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between pb-2">
                        <span className="text-xs font-bold text-white uppercase tracking-wider">
                          Professional Certifications ({selectedAgentProfile?.verified_certifications?.verified_entries?.length || 0})
                        </span>
                      </div>

                      {selectedAgentProfile?.verified_certifications?.verified_entries?.length > 0 ? (
                        <div className="space-y-3">
                          {selectedAgentProfile.verified_certifications.verified_entries.map((cert, idx) => (
                            <div key={cert.agent_certification_id || idx} className="p-4 rounded-xl bg-[#0d1428] border border-[#1b2542] space-y-2">
                              <div className="flex items-start justify-between">
                                <div>
                                  <h4 className="text-sm font-bold text-white">{cert.certification_name || 'Certification'}</h4>
                                  <p className="text-xs text-indigo-400 font-medium">{cert.issuing_organization || 'Issuing Authority'}</p>
                                </div>
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                  cert.status === 'VERIFIED'
                                    ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40'
                                    : 'bg-amber-950/70 text-amber-300 border-amber-500/40'
                                }`}>
                                  {cert.status}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-400 grid grid-cols-2 gap-2">
                                <span>Certificate #: <strong className="text-slate-300">{cert.certificate_number}</strong></span>
                                <span>Issued: {cert.issue_date}</span>
                              </div>
                              {cert.credential_url && (
                                <div className="pt-2 border-t border-[#1b2542]">
                                  <a 
                                    href={cert.credential_url} 
                                    target="_blank" 
                                    rel="noreferrer"
                                    className="text-indigo-400 hover:text-indigo-300 text-xs inline-flex items-center gap-1"
                                  >
                                    <span>Verify Credential Link</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="py-10 text-center bg-[#0d1428] rounded-xl border border-[#1b2542]">
                          <Award className="w-8 h-8 text-slate-600 mx-auto mb-2" />
                          <p className="text-xs font-semibold text-slate-300">No certifications recorded</p>
                          <p className="text-[11px] text-slate-500 mt-0.5">Candidate has not yet submitted verified certifications.</p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* TAB 4: ASSESSMENTS & ML FIT */}
                  {agentModalTab === 'assessments' && (
                    <div className="space-y-4">
                      {/* Overall Assessment Score & Competency */}
                      <div className="p-4 rounded-xl bg-[#0d1428] border border-[#1b2542] flex items-center justify-between">
                        <div>
                          <span className="text-[10px] text-slate-400 uppercase font-bold">Competency Classification</span>
                          <div className="mt-1 flex items-center gap-2">
                            <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${getCompetencyBadgeStyle(selectedAgent.predicted_competency)}`}>
                              {selectedAgent.predicted_competency || 'Unassessed'}
                            </span>
                            {selectedAgent.confidence_percent && (
                              <span className="text-xs text-slate-400 font-mono">
                                ({selectedAgent.confidence_percent}% confidence)
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-slate-400 uppercase font-bold">Latest Score</span>
                          <p className="text-xl font-bold font-sora text-white">
                            {selectedAgent.assessment_score != null ? `${selectedAgent.assessment_score}%` : 'N/A'}
                          </p>
                        </div>
                      </div>

                      {/* Sub-skill Breakdown */}
                      {selectedAgentProfile?.assessment_summary?.scores && (
                        <div className="p-4 rounded-xl bg-[#0d1428] border border-[#1b2542] space-y-3">
                          <h4 className="text-xs font-bold font-sora text-white uppercase tracking-wider">Sub-Competency Breakdown</h4>
                          <div className="grid grid-cols-2 gap-3 text-xs">
                            <div className="p-2.5 rounded-lg bg-[#0b1020] border border-[#1e2a4a]">
                              <span className="text-slate-400 block text-[10px]">Communication</span>
                              <span className="font-bold text-white text-sm">
                                {selectedAgentProfile.assessment_summary.scores.communication ?? '—'}%
                              </span>
                            </div>
                            <div className="p-2.5 rounded-lg bg-[#0b1020] border border-[#1e2a4a]">
                              <span className="text-slate-400 block text-[10px]">Product Knowledge</span>
                              <span className="font-bold text-white text-sm">
                                {selectedAgentProfile.assessment_summary.scores.product_knowledge ?? '—'}%
                              </span>
                            </div>
                            <div className="p-2.5 rounded-lg bg-[#0b1020] border border-[#1e2a4a]">
                              <span className="text-slate-400 block text-[10px]">Sales Outreach</span>
                              <span className="font-bold text-white text-sm">
                                {selectedAgentProfile.assessment_summary.scores.sales_skill ?? '—'}%
                              </span>
                            </div>
                            <div className="p-2.5 rounded-lg bg-[#0b1020] border border-[#1e2a4a]">
                              <span className="text-slate-400 block text-[10px]">Customer Service</span>
                              <span className="font-bold text-white text-sm">
                                {selectedAgentProfile.assessment_summary.scores.customer_service ?? '—'}%
                              </span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-[#1b2542] flex items-center justify-between bg-[#0d1428]">
              <span className="text-xs text-slate-500">
                VerifyMesh Talent Dossier &bull; Officer Inspection Mode
              </span>
              <button
                type="button"
                onClick={() => {
                  setIsAgentModalOpen(false);
                  setSelectedAgent(null);
                  setSelectedAgentProfile(null);
                }}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#12192e] text-slate-300 hover:text-white hover:bg-[#1a2542] border border-[#2b3a67] transition-all cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}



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
            className="w-full max-w-4xl max-h-[90vh] bg-[#0b1020] rounded-2xl shadow-2xl border border-[#202e52] flex flex-col overflow-hidden transition-all text-[#e8ebf7]"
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
              ) : (
                <div className="space-y-4">
                  {taskApplicants.map((app) => {
                    const isAssigned = app.status === 'Assigned';
                    const isShortlisted = app.status === 'Shortlisted';
                    const isRejected = app.status === 'Rejected';

                    return (
                      <div
                        key={app.application_id}
                        className={`p-5 rounded-xl border transition-all ${
                          isAssigned
                            ? 'bg-emerald-950/30 border-emerald-500/40'
                            : isShortlisted
                            ? 'bg-blue-950/30 border-blue-500/40'
                            : isRejected
                            ? 'bg-rose-950/20 border-rose-900/40 opacity-75'
                            : 'bg-[#0d1428] border-[#1b2542] hover:border-[#2b3a67]'
                        }`}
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
                                {!isShortlisted && (
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateApplicationStatus(app.application_id, 'Shortlisted')}
                                    disabled={isActionProcessing}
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
                                  onClick={() => handleAssignTask(app.application_id)}
                                  disabled={
                                    isActionProcessing ||
                                    !app.meets_prerequisites ||
                                    selectedTaskForApplicants?.status !== 'ACTIVE' ||
                                    (selectedTaskForApplicants?.remaining_positions ??
                                      Math.max(0, (selectedTaskForApplicants?.positions_count || 1) - taskApplicants.filter(a => a.status === 'Assigned').length)) <= 0
                                  }
                                  title={
                                    !app.meets_prerequisites
                                      ? 'Applicant does not satisfy all mandatory prerequisites'
                                      : selectedTaskForApplicants?.status !== 'ACTIVE'
                                      ? `Task is ${selectedTaskForApplicants?.status || 'unavailable'} (must be ACTIVE)`
                                      : 'Assign this task to applicant'
                                  }
                                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white shadow-sm transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>Assign Task</span>
                                </button>
                              </>
                            )}
                            {isAssigned && (
                              <div className="flex items-center gap-2 flex-wrap justify-end">
                                <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300 bg-emerald-950/70 px-3 py-1 rounded-lg border border-emerald-500/40">
                                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                                  <span>
                                    Assigned{app.assigned_at ? ` (${new Date(app.assigned_at).toLocaleDateString()})` : ''}
                                  </span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleUnassignTask(app.application_id)}
                                  disabled={isActionProcessing}
                                  title="Cancel assignment and reopen position"
                                  className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-950/40 text-amber-300 hover:text-white border border-amber-500/40 cursor-pointer disabled:opacity-50"
                                >
                                  Unassign
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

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

                        {(app.specialisations?.length > 0 || app.declared_skills?.length > 0) && (
                          <div className="mt-2.5 p-2.5 rounded-xl bg-[#070b14] border border-[#1b2542] flex items-center gap-2 flex-wrap text-[11px]">
                            <span className="text-slate-400 font-medium">Profile Skills (Self-Declared):</span>
                            {app.specialisations?.map((cat) => (
                              <span key={`cat-${cat.category_id}`} className="px-2 py-0.5 rounded-md bg-indigo-950/60 text-indigo-300 border border-indigo-500/30 font-semibold">
                                {cat.category_name}
                              </span>
                            ))}
                            {app.declared_skills?.slice(0, 6).map((sk) => (
                              <span key={`sk-${sk.skill_id}`} className="px-2 py-0.5 rounded-md bg-[#131d3b] text-slate-200 border border-[#24335c]">
                                {sk.skill_name}
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Stage 1 Ineligible Notice — Explains why Stage 2 is not run */}
                        {!app.meets_prerequisites && (
                          <div className="mt-3 p-3 rounded-xl bg-slate-900/60 border border-slate-800 text-slate-300 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs">
                              <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                              <div>
                                <span className="font-bold text-white">Ineligible — Stage 1 Gate Incomplete</span>
                                <p className="text-[11px] text-slate-400">
                                  Stage 2 suitability scoring is not executed for applicants who do not meet mandatory prerequisites.
                                </p>
                              </div>
                            </div>
                            <span className="text-[10px] px-2 py-0.5 rounded font-semibold bg-rose-950/70 text-rose-300 border border-rose-500/40 shrink-0">
                              Stage 2 Bypassed
                            </span>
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
              )}
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-[#1b2542] bg-[#0d1428] flex items-center justify-between">
              <span className="text-xs text-slate-400 font-medium">
                {taskApplicants.length} applicant{taskApplicants.length === 1 ? '' : 's'} on record
              </span>
              <button
                type="button"
                onClick={() => {
                  setIsApplicantsModalOpen(false);
                  setSelectedTaskForApplicants(null);
                  setTaskApplicants([]);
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
      {/* MODAL: ASSIGNMENT WARNING (SCORE BELOW ADVISORY THRESHOLD) */}
      {/* ========================================================= */}
      {assignWarningModal.isOpen && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
          <div
            className="w-full max-w-lg bg-[#0b1020] rounded-2xl shadow-2xl border border-amber-500/50 flex flex-col overflow-hidden text-[#e8ebf7]"
            role="dialog"
            aria-modal="true"
          >
            <div className="p-5 border-b border-[#1b2542] flex items-center justify-between bg-amber-950/20">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-950/80 border border-amber-500/40 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5 text-amber-400" />
                </div>
                <div>
                  <h3 className="text-base font-bold font-sora text-white">
                    Advisory Suitability Warning
                  </h3>
                  <span className="text-xs text-amber-300 font-medium">
                    Administrative Override Required
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAssignWarningModal({ isOpen: false, applicant: null, overrideReason: '' })}
                className="text-slate-400 hover:text-white p-2 rounded-xl hover:bg-[#151f38] transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs sm:text-sm">
              <div className="p-3.5 rounded-xl bg-amber-950/30 border border-amber-500/30 text-amber-200 space-y-1.5">
                <p className="font-semibold text-white">
                  Candidate suitability score ({assignWarningModal.applicant?.suitability_percent}%) is below the advisory threshold (&tau; = {assignWarningModal.applicant?.applied_threshold ?? '0.60'}).
                </p>
                <p className="text-xs text-amber-200/80 leading-relaxed">
                  Stage 2 Machine Learning recommends manual workforce review for candidate <strong className="text-white">{assignWarningModal.applicant?.full_name}</strong>. While authorized administrators retain final authority to assign this task, platform governance requires an override justification to be logged to the immutable audit trail.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
                  Override Justification <span className="text-amber-400">*</span>
                </label>
                <textarea
                  rows={3}
                  value={assignWarningModal.overrideReason}
                  onChange={(e) => setAssignWarningModal(prev => ({ ...prev, overrideReason: e.target.value }))}
                  placeholder="Provide authoritative reasoning for assigning below threshold (e.g. Exceptional verified domain experience in supervisor reference)..."
                  className="w-full p-3 rounded-xl bg-[#070b14] border border-[#1b2542] focus:border-amber-500 focus:outline-none text-white text-xs placeholder:text-slate-500 transition-colors"
                />
              </div>
            </div>

            <div className="p-4 border-t border-[#1b2542] bg-[#0d1428] flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setAssignWarningModal({ isOpen: false, applicant: null, overrideReason: '' })}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#12192e] text-slate-300 hover:text-white border border-[#2b3a67] transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleAssignTask(assignWarningModal.applicant?.application_id, assignWarningModal.overrideReason)}
                disabled={!assignWarningModal.overrideReason?.trim() || isActionProcessing}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-500 hover:to-amber-600 disabled:opacity-50 text-white shadow-sm transition-all flex items-center gap-1.5 cursor-pointer"
              >
                {isActionProcessing ? 'Logging Override...' : 'Confirm Assignment & Log Override'}
              </button>
            </div>
          </div>
        </div>
      )}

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
