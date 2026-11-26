import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation, useSearchParams, Link } from 'react-router-dom';
import { 
  LayoutGrid, 
  User, 
  ListChecks, 
  HelpCircle, 
  LogOut, 
  ChevronDown, 
  ChevronLeft,
  ChevronRight,
  Check, 
  ArrowRight, 
  Sparkles, 
  ShieldCheck, 
  CheckCircle2, 
  Briefcase, 
  Clock, 
  AlertCircle, 
  X,
  RefreshCw,
  Star,
  XCircle,
  Send,
  Video,
  ExternalLink
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { competencyService } from '../services/competencyService';
import { CompetencyDetailsModal } from '../components/dashboard/CompetencyDetailsModal';
import { TaskModal } from '../components/dashboard/TaskModal';
import { HelpModal } from '../components/dashboard/HelpModal';
import { AssignedTaskCard } from '../components/dashboard/AssignedTaskCard';
import { NotificationBell } from '../components/dashboard/NotificationBell';
import { formatDateDisplay } from '../utils/taskStatusUtils';

const VALID_AGENT_TABS = ['overview', 'assigned', 'available', 'applications'];

export const AgentDashboard = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const currentPath = location.pathname;

  // Sidebar collapsible state matching ProfilePage
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  // Active user menu dropdown
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);

  // Modals state
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);
  const [selectedTask, setSelectedTask] = useState(null);
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [isHelpModalOpen, setIsHelpModalOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState(null);
  const [agentProfile, setAgentProfile] = useState(null);
  const [taskFilter, setTaskFilter] = useState('all'); // 'all', 'eligible', 'assessment_needed'

  const tabParam = searchParams.get('tab');
  const activeTab = VALID_AGENT_TABS.includes(tabParam)
    ? tabParam
    : currentPath === '/tasks'
      ? 'available'
      : 'overview';

  const selectTab = (nextTab, nextTaskFilter = null) => {
    const resolved = VALID_AGENT_TABS.includes(nextTab) ? nextTab : 'overview';
    if (nextTaskFilter) {
      setTaskFilter(nextTaskFilter);
    }
    if (location.pathname !== '/dashboard') {
      navigate(resolved === 'overview' ? '/dashboard' : `/dashboard?tab=${resolved}`);
    } else {
      setSearchParams(resolved === 'overview' ? {} : { tab: resolved });
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // User Avatar synced with ProfilePage
  const avatarStorageKey = user?.id ? `verifymesh_agent_avatar_${user.id}` : 'verifymesh_agent_avatar';
  const [avatarUrl, setAvatarUrl] = useState(() => {
    try {
      return localStorage.getItem(avatarStorageKey) || null;
    } catch {
      return null;
    }
  });

  // Helper: check if a task genuinely needs assessment (hard-prerequisites MUST be satisfied first)
  const isAssessmentGenuinelyNeeded = (t) => {
    const certMet = t.prerequisites?.certification_met !== false;
    const expMet = t.prerequisites?.experience_met !== false;
    return certMet && expMet && (t.state === 'Assessment Needed' || !t.prerequisites?.assessment_met);
  };

  const openAssessmentForTask = (task = null) => {
    if (task && (task.task_id || task.id)) {
      const tId = task.task_id || task.id;
      const unpassed = task.required_topics?.find(rt => rt.status !== 'Passed');
      const targetTopic = unpassed || task.required_topics?.[0];
      const queryStr = targetTopic ? `?topicId=${targetTopic.topic_id}` : '';
      navigate(`/agent/assessment/${tId}${queryStr}`);
    } else {
      const taskNeedingExam = availableTasks.find(t => isAssessmentGenuinelyNeeded(t));
      if (taskNeedingExam) {
        const tId = taskNeedingExam.task_id || taskNeedingExam.id;
        const unpassed = taskNeedingExam.required_topics?.find(rt => rt.status !== 'Passed');
        const targetTopic = unpassed || taskNeedingExam.required_topics?.[0];
        const queryStr = targetTopic ? `?topicId=${targetTopic.topic_id}` : '';
        navigate(`/agent/assessment/${tId}${queryStr}`);
      } else {
        navigate('/agent/assessment/general');
      }
    }
  };

  const handleProceedToApply = (taskId) => {
    const targetTask = tasks.find(t => (t.task_id || t.id) === taskId);
    if (targetTask) {
      setSelectedTask(targetTask);
      setIsTaskModalOpen(true);
    }
  };

  const effectiveTaskFilter = ['all', 'eligible', 'assessment_needed'].includes(taskFilter)
    ? taskFilter
    : 'all';

  // Dynamic Assessment State
  const [isCheckingStatus, setIsCheckingStatus] = useState(true);
  const [hasCompletedAssessment, setHasCompletedAssessment] = useState(false);
  const [currentCompetency, setCurrentCompetency] = useState(null);
  const [evaluationDecision, setEvaluationDecision] = useState(null);
  const [currentConfidence, setCurrentConfidence] = useState(null);
  const [formData, setFormData] = useState(null);
  const [predictionData, setPredictionData] = useState(null);

  // Live Tasks & Confirmed Assignments
  const [tasks, setTasks] = useState([]);
  const [isLoadingTasks, setIsLoadingTasks] = useState(true);
  const [myApplications, setMyApplications] = useState([]);
  const [myAssignments, setMyAssignments] = useState([]);
  const [isLoadingAssignments, setIsLoadingAssignments] = useState(true);
  const [assignmentFilter, setAssignmentFilter] = useState('active'); // 'active' | 'completed'
  const [dashboardError, setDashboardError] = useState(null);
  const [retakeRequests, setRetakeRequests] = useState([]);
  const [retakeModal, setRetakeModal] = useState({ isOpen: false, topicId: null, topicName: '' });
  const [retakeReason, setRetakeReason] = useState('');
  const [retakeError, setRetakeError] = useState(null);
  const [isSubmittingRetake, setIsSubmittingRetake] = useState(false);

  const loadRetakeRequests = async () => {
    try {
      const res = await competencyService.getRetakeRequests();
      if (res?.success && Array.isArray(res.data)) {
        setRetakeRequests(res.data);
      }
    } catch {
      // ignore silently on initial load
    }
  };

  const handleSubmitRetakeRequest = async (e) => {
    e.preventDefault();
    if (!retakeModal.topicId) return;
    setIsSubmittingRetake(true);
    setRetakeError(null);
    try {
      await competencyService.requestTopicRetake(retakeModal.topicId, retakeReason);
      setRetakeModal({ isOpen: false, topicId: null, topicName: '' });
      setRetakeReason('');
      await loadRetakeRequests();
    } catch (err) {
      setRetakeError(err?.message || 'Failed to submit retake request.');
    } finally {
      setIsSubmittingRetake(false);
    }
  };

  // Load live dashboard state from authoritative backend
  const fetchDashboardData = async () => {
    loadRetakeRequests();
    setIsCheckingStatus(true);
    setIsLoadingTasks(true);
    setIsLoadingAssignments(true);
    setDashboardError(null);

    try {
      // 1. Check assessment status
      let backendStatus = null;
      let backendReachable = false;
      try {
        const res = await competencyService.getAgentStatus();
        if (res?.success !== undefined) {
          backendReachable = true;
          if (res.success) backendStatus = res;
        }
      } catch (err) {
        console.error('Error fetching agent status:', err);
      }

      const directCompetency = user?.competency_level || user?.competencyLevel;
      const hasAssessed = Boolean(
        backendReachable
          ? (backendStatus?.has_assessed && backendStatus?.competency_level && backendStatus?.competency_level !== 'Not Yet Assessed')
          : (directCompetency && directCompetency !== 'Not Yet Assessed')
      );

      if (hasAssessed) {
        const resolvedCompetency =
          (backendStatus?.competency_level && backendStatus.competency_level !== 'Not Yet Assessed')
            ? backendStatus.competency_level
            : (directCompetency && directCompetency !== 'Not Yet Assessed' ? directCompetency : 'Eligible');

        const resolvedDecision =
          (backendStatus?.evaluation_decision && backendStatus.evaluation_decision !== 'Not Yet Evaluated')
            ? backendStatus.evaluation_decision
            : 'Eligible';

        const resolvedConfidence = backendStatus?.confidence ?? 78;

        const resolvedPrediction =
          backendStatus?.prediction_data ||
          {
            predicted_competency: resolvedCompetency,
            evaluation_decision: resolvedDecision,
            confidence: resolvedConfidence,
            tier_info: {
              title: resolvedCompetency,
              description: 'AI-assisted prediction based on your verified competency profile.'
            }
          };

        setHasCompletedAssessment(true);
        setCurrentCompetency(resolvedCompetency);
        setEvaluationDecision(resolvedDecision);
        setCurrentConfidence(resolvedConfidence);
        setPredictionData(resolvedPrediction);
        if (backendStatus?.assessment) {
          setFormData(backendStatus.assessment);
        }
      } else {
        setHasCompletedAssessment(false);
        setCurrentCompetency(null);
        setEvaluationDecision(null);
        setCurrentConfidence(null);
        setPredictionData(null);
        setFormData(null);
      }
    } catch (err) {
      console.error('Assessment status error:', err);
      setHasCompletedAssessment(false);
      setCurrentCompetency(null);
      setEvaluationDecision(null);
      setCurrentConfidence(null);
    } finally {
      setIsCheckingStatus(false);
    }

    // 2. Fetch Tasks with Eligibility
    try {
      const taskRes = await competencyService.getAgentTasks();
      if (taskRes?.success && Array.isArray(taskRes.tasks)) {
        setTasks(taskRes.tasks);
      } else {
        setTasks([]);
        if (taskRes?.error) {
          setDashboardError(taskRes.error);
        }
      }
    } catch (err) {
      console.error('Error loading tasks:', err);
      setTasks([]);
      setDashboardError('Unable to load your work opportunities. Please verify your connection.');
    } finally {
      setIsLoadingTasks(false);
    }

    // 3. Fetch authenticated agent profile for verified readiness & missing requirements
    try {
      const profRes = await competencyService.getProfile();
      if (profRes?.success && profRes.data) {
        setAgentProfile(profRes.data);
        if (profRes.data.avatar_url) {
          setAvatarUrl(profRes.data.avatar_url);
        }
      }
    } catch (err) {
      console.error('Error loading agent profile:', err);
    }

    // 4. Fetch authenticated agent applications & confirmed assignments
    try {
      const [appsRes, assignmentsRes] = await Promise.all([
        competencyService.getAgentApplications(),
        competencyService.getAgentAssignments(),
      ]);
      if (appsRes?.success && Array.isArray(appsRes.data)) {
        setMyApplications(appsRes.data);
      }
      if (assignmentsRes?.success && Array.isArray(assignmentsRes.data)) {
        setMyAssignments(assignmentsRes.data);
      } else {
        setMyAssignments([]);
      }
    } catch (err) {
      console.error('Error loading agent applications or assignments:', err);
      setMyAssignments([]);
    } finally {
      setIsLoadingAssignments(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, [user]);

  // Handle Assessment Completion
  const handleAssessmentComplete = async (newPrediction, newForm) => {
    const newTier = newPrediction.predicted_competency || newPrediction.prediction || 'Eligible';
    const newDecision = newPrediction.evaluation_decision || (newTier === 'Eligible' ? 'Eligible' : 'Not Eligible');
    const newConf = newPrediction.confidence || 78;

    setHasCompletedAssessment(true);
    setCurrentCompetency(newTier);
    setEvaluationDecision(newDecision);
    setCurrentConfidence(newConf);
    setPredictionData(newPrediction);
    if (newForm) setFormData(newForm);

    setToastMessage(`Assessment evaluated! Competency: ${newTier} • Evaluation: ${newDecision} (${newConf}% confidence).`);
    setTimeout(() => setToastMessage(null), 6000);

    // Refresh tasks and audit activities from backend
    try {
      await fetchDashboardData();
    } catch (err) {
      console.error('Error refreshing post-assessment:', err);
    }
  };

  // Callback on successful task application submission
  const handleApplySuccess = async (taskId, newStatus) => {
    setToastMessage(`Application successfully submitted! Status: ${newStatus}`);
    setTimeout(() => setToastMessage(null), 5000);
    try {
      const [taskRes, appRes, asgRes] = await Promise.all([
        competencyService.getAgentTasks(),
        competencyService.getAgentApplications(),
        competencyService.getAgentAssignments(),
      ]);
      if (taskRes?.success && Array.isArray(taskRes.tasks)) setTasks(taskRes.tasks);
      if (appRes?.success && Array.isArray(appRes.data)) setMyApplications(appRes.data);
      if (asgRes?.success && Array.isArray(asgRes.data)) setMyAssignments(asgRes.data);
    } catch (err) {
      console.error('Error refreshing post-apply:', err);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const openTaskModal = (task) => {
    const tId = task?.task_id || task?.id;
    if (tId) {
      navigate(`/tasks/${tId}`);
      return;
    }
    setSelectedTask(task);
    setIsTaskModalOpen(true);
  };

  // Helper for task state badge styling following 8-step precedence in Dark SaaS Theme
  const getTaskStateBadge = (task) => {
    const state = task.state || 'Requirements Pending';

    // 1. Assigned
    if (state === 'Assigned' || task.application_status === 'Assigned') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-950/60 text-emerald-400 border border-emerald-500/40">
          <CheckCircle2 className="w-3 h-3 text-emerald-400" />
          Assigned
        </span>
      );
    }

    // 2. Application Submitted
    if (state === 'Application Submitted' || task.application_status === 'Application Submitted') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-950/60 text-blue-300 border border-blue-500/40">
          <Clock className="w-3 h-3 text-blue-400" />
          Application Submitted
        </span>
      );
    }

    // 3. Under Review
    if (state === 'Under Review' || task.application_status === 'Under Review') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-950/60 text-amber-300 border border-amber-500/40">
          <Clock className="w-3 h-3 text-amber-400" />
          Under Review
        </span>
      );
    }

    // 4. Shortlisted
    if (state === 'Shortlisted' || task.application_status === 'Shortlisted') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-950/60 text-indigo-300 border border-indigo-500/40">
          <Sparkles className="w-3 h-3 text-indigo-400" />
          Shortlisted
        </span>
      );
    }

    // 5. Ready to Apply
    if (state === 'Ready to Apply' || task.can_apply) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-950/60 text-emerald-400 border border-emerald-500/40">
          <Check className="w-3 h-3 text-emerald-400" />
          Ready to Apply
        </span>
      );
    }

    // 6. Certification Required
    if (state === 'Certification Required') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-950/60 text-rose-400 border border-rose-500/40" title={task.blocking_reason}>
          <AlertCircle className="w-3 h-3 text-rose-400" />
          Certification Required
        </span>
      );
    }

    // 7. Verification Pending
    if (state === 'Verification Pending') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-950/60 text-amber-300 border border-amber-500/40">
          <Clock className="w-3 h-3 text-amber-400" />
          Verification Pending
        </span>
      );
    }

    // 8. Assessment Needed
    if (state === 'Assessment Needed') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-950/60 text-purple-300 border border-purple-500/40">
          <AlertCircle className="w-3 h-3 text-purple-400" />
          Assessment Needed
        </span>
      );
    }

    // Other specific blocking reasons
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-900/60 text-slate-400 border border-slate-700/60">
        {state}
      </span>
    );
  };

  // Authoritative clean name & initials
  const rawName = agentProfile?.full_name || user?.fullName || user?.username || 'Agent';
  const cleanName = rawName.replace(/\s*\(Verified\)/gi, '').trim();
  const firstName = cleanName.split(' ')[0] || 'Agent';

  const userInitials = cleanName
    ? cleanName.split(' ').filter(Boolean).map(n => n[0]).join('').substring(0, 2).toUpperCase()
    : 'AG';

  // Separate confirmed assignments from available tasks cleanly
  const activeAssignments = myAssignments.filter(a => a.assignment_status === 'ASSIGNED');
  const completedAssignments = myAssignments.filter(a => a.assignment_status === 'COMPLETED');
  const confirmedAssignedTaskIds = new Set(activeAssignments.map(a => Number(a.task_id)));
  const availableTasks = tasks.filter(
    t => !t.has_confirmed_assignment && !confirmedAssignedTaskIds.has(Number(t.task_id || t.id))
  );
  const displayedAssignments = assignmentFilter === 'completed' ? completedAssignments : activeAssignments;

  // Work Overview metrics computed strictly from authoritative backend records
  const availableCount = availableTasks.filter(t => t.can_apply === true || t.state === 'Ready to Apply').length;
  const assessmentNeededCount = availableTasks.filter(t => isAssessmentGenuinelyNeeded(t)).length;
  const underReviewCount = myApplications.filter(a =>
    ['Application Submitted', 'Under Review', 'Shortlisted'].includes(a.status)
  ).length;
  const acceptedCount = activeAssignments.length;
  const qualifiedCount = availableTasks.filter(t =>
    t.can_apply === true ||
    t.state === 'Ready to Apply' ||
    t.is_eligible === true ||
    (t.prerequisites?.certification_met && t.prerequisites?.assessment_met && t.prerequisites?.experience_met)
  ).length;

  const pipelineApplications = myApplications.filter(a => a.status !== 'Assigned');
  const assignedApplications = myApplications.filter(a => a.status === 'Assigned');

  // Filter available tasks based on selected tab (never includes confirmed assigned tasks)
  const filteredTasks = availableTasks.filter(t => {
    if (effectiveTaskFilter === 'eligible') return t.can_apply === true || t.state === 'Ready to Apply';
    if (effectiveTaskFilter === 'assessment_needed') return isAssessmentGenuinelyNeeded(t);
    return true;
  });

  return (
    <div className="min-h-screen bg-[#070b14] text-[#e8ebf7] flex flex-col font-sans relative selection:bg-[#5a69f0]/40 selection:text-white">
      {/* Ambient background glows */}
      <div className="fixed top-0 left-1/4 w-96 h-96 bg-blue-600/10 rounded-full blur-3xl pointer-events-none -z-10" />
      <div className="fixed bottom-10 right-10 w-96 h-96 bg-indigo-600/10 rounded-full blur-3xl pointer-events-none -z-10" />

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-20 right-6 z-50 bg-[#0d1428] text-white px-4 py-3 rounded-xl shadow-2xl border border-[#2b3a67] flex items-center gap-3 text-xs sm:text-sm animate-in slide-in-from-top-4 duration-300">
          <Sparkles className="w-4 h-4 text-indigo-400" />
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

      {/* ================================================================= */}
      {/* TOP NAVBAR (Exact design language from Profile & Auth) */}
      {/* ================================================================= */}
      <header className="bg-[#080d1a]/95 border-b border-[#1b2542] px-4 sm:px-8 h-16 flex items-center justify-between sticky top-0 z-40 backdrop-blur-md">
        {/* Left: Brand */}
        <button
          type="button"
          className="flex items-center gap-3 select-none cursor-pointer" 
          onClick={() => selectTab('overview')}
        >
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#4b5bd8] to-[#6f7dff] flex items-center justify-center p-2 shadow-lg shadow-indigo-500/25 shrink-0">
            <svg viewBox="0 0 28 28" fill="none" className="w-full h-full text-white">
              <path d="M6 8V18C6 20.2091 7.79086 22 10 22H20" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
              <path d="M10 17L15 13L21 16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="10" cy="17" r="2.2" fill="currentColor" />
              <circle cx="15" cy="13" r="2.2" fill="currentColor" />
              <circle cx="21" cy="16" r="2.2" fill="currentColor" />
            </svg>
          </div>
          <span className="font-sora text-lg sm:text-xl font-bold text-white tracking-tight leading-none">
            VerifyMesh
          </span>
        </button>

        {/* Right: Notifications & User Profile */}
        <div className="flex items-center gap-3 sm:gap-4">
          <NotificationBell />

          {/* User Profile Pill & Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
              className="flex items-center gap-2.5 p-1 sm:px-2 rounded-xl hover:bg-[#151f38] transition-colors cursor-pointer select-none"
            >
              {avatarUrl ? (
                <img 
                  src={avatarUrl} 
                  alt={cleanName} 
                  className="w-8 h-8 rounded-full object-cover border border-[#2b3a67] shadow-xs" 
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 text-white font-bold text-xs flex items-center justify-center shadow-xs">
                  {userInitials}
                </div>
              )}
              <div className="text-left hidden sm:block">
                <p className="text-xs font-semibold text-white leading-tight">
                  {cleanName}
                </p>
                <p className="text-[10px] text-slate-400 leading-tight">
                  {user?.role || 'Agent'}
                </p>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {isUserMenuOpen && (
              <div className="absolute right-0 mt-2 w-56 bg-[#0d1428] rounded-xl shadow-2xl border border-[#2b3a67] py-1.5 z-50 animate-in fade-in zoom-in-95 duration-150 text-xs">
                <div className="px-3.5 py-2 border-b border-[#1e2a4a] sm:hidden">
                  <p className="text-xs font-semibold text-white">{cleanName}</p>
                  <p className="text-[10px] text-slate-400">Agent</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsUserMenuOpen(false);
                    selectTab('overview');
                  }}
                  className="w-full text-left px-3.5 py-2.5 font-semibold text-white bg-[#1a2850] flex items-center gap-2 cursor-pointer"
                >
                  <LayoutGrid className="w-3.5 h-3.5 text-indigo-400" />
                  Dashboard
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsUserMenuOpen(false);
                    navigate('/profile');
                  }}
                  className="w-full text-left px-3.5 py-2.5 font-medium text-slate-300 hover:bg-[#15203d] hover:text-white flex items-center gap-2 cursor-pointer"
                >
                  <User className="w-3.5 h-3.5 text-slate-400" />
                  My Profile
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsUserMenuOpen(false);
                    openAssessmentForTask();
                  }}
                  className="w-full text-left px-3.5 py-2.5 font-semibold text-indigo-400 hover:bg-indigo-950/40 flex items-center gap-2 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                  {hasCompletedAssessment ? 'Retake Assessment' : 'Complete Assessment'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsUserMenuOpen(false);
                    setIsHelpModalOpen(true);
                  }}
                  className="w-full text-left px-3.5 py-2.5 font-medium text-slate-300 hover:bg-[#15203d] hover:text-white flex items-center gap-2 cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5 text-slate-400" />
                  Help &amp; Documentation
                </button>
                <div className="border-t border-[#1e2a4a] my-1" />
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full text-left px-3.5 py-2.5 font-medium text-rose-400 hover:bg-rose-950/40 flex items-center gap-2 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* ================================================================= */}
      {/* MAIN CONTAINER: SIDEBAR + CONTENT */}
      {/* ================================================================= */}
      <div className="flex-1 flex max-w-[1600px] w-full mx-auto relative">
        {/* Left Collapsible Sticky Sidebar */}
        <aside 
          className={`bg-[#080d1a] border-r border-[#1b2542] flex flex-col justify-between p-3.5 shrink-0 transition-all duration-300 ease-in-out sticky top-16 h-[calc(100vh-4rem)] overflow-y-auto ${
            isSidebarCollapsed ? 'w-20' : 'w-56 lg:w-60'
          }`}
        >
          {/* Top Navigation Links */}
          <div className="space-y-1.5">
            {/* Collapse / Expand Toggle Button */}
            <div className="flex items-center justify-end pb-2">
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

            {/* Dashboard Link */}
            <button
              type="button"
              onClick={() => selectTab('overview')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm transition-all cursor-pointer ${
                activeTab === 'overview'
                  ? 'font-semibold bg-gradient-to-r from-[#2942d9] via-[#465deb] to-[#6074f7] shadow-[0_0_20px_rgba(70,93,235,0.45)] text-white'
                  : 'font-medium text-slate-400 hover:text-white hover:bg-[#121a30]'
              } ${isSidebarCollapsed ? 'justify-center' : ''}`}
              title="Dashboard"
            >
              <LayoutGrid className={`w-4 h-4 shrink-0 ${activeTab === 'overview' ? 'text-white' : 'text-slate-400'}`} />
              {!isSidebarCollapsed && <span>Dashboard</span>}
            </button>

            {/* My Assigned Tasks Link */}
            <button
              type="button"
              onClick={() => selectTab('assigned')}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm transition-all cursor-pointer ${
                activeTab === 'assigned'
                  ? 'font-semibold bg-gradient-to-r from-[#2942d9] via-[#465deb] to-[#6074f7] shadow-[0_0_20px_rgba(70,93,235,0.45)] text-white'
                  : 'font-medium text-slate-400 hover:text-white hover:bg-[#121a30]'
              } ${isSidebarCollapsed ? 'justify-center' : ''}`}
              title="My Assigned Tasks"
            >
              <Briefcase className={`w-4 h-4 shrink-0 ${activeTab === 'assigned' ? 'text-white' : 'text-emerald-400'}`} />
              {!isSidebarCollapsed && (
                <>
                  <span className="truncate">Assigned Tasks</span>
                  {activeAssignments.length > 0 && (
                    <span className={`ml-auto px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                      activeTab === 'assigned'
                        ? 'bg-white/20 text-white'
                        : 'bg-emerald-950/70 text-emerald-400 border border-emerald-500/40'
                    }`}>
                      {activeAssignments.length}
                    </span>
                  )}
                </>
              )}
            </button>

            {/* Available Tasks Link */}
            <button
              type="button"
              onClick={() => selectTab('available', 'all')}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm transition-all cursor-pointer ${
                activeTab === 'available'
                  ? 'font-semibold bg-gradient-to-r from-[#2942d9] via-[#465deb] to-[#6074f7] shadow-[0_0_20px_rgba(70,93,235,0.45)] text-white'
                  : 'font-medium text-slate-400 hover:text-white hover:bg-[#121a30]'
              } ${isSidebarCollapsed ? 'justify-center' : ''}`}
              title="Available Tasks"
            >
              <ListChecks className={`w-4 h-4 shrink-0 ${activeTab === 'available' ? 'text-white' : 'text-slate-400'}`} />
              {!isSidebarCollapsed && (
                <>
                  <span className="truncate">Available Tasks</span>
                  {availableTasks.length > 0 && (
                    <span className={`ml-auto px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                      activeTab === 'available'
                        ? 'bg-white/20 text-white'
                        : 'bg-[#151f38] text-slate-300 border border-[#2b3a67]'
                    }`}>
                      {availableTasks.length}
                    </span>
                  )}
                </>
              )}
            </button>

            {/* My Applications Link */}
            <button
              type="button"
              onClick={() => selectTab('applications')}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm transition-all cursor-pointer ${
                activeTab === 'applications'
                  ? 'font-semibold bg-gradient-to-r from-[#2942d9] via-[#465deb] to-[#6074f7] shadow-[0_0_20px_rgba(70,93,235,0.45)] text-white'
                  : 'font-medium text-slate-400 hover:text-white hover:bg-[#121a30]'
              } ${isSidebarCollapsed ? 'justify-center' : ''}`}
              title="My Applications"
            >
              <Clock className={`w-4 h-4 shrink-0 ${activeTab === 'applications' ? 'text-white' : 'text-amber-400'}`} />
              {!isSidebarCollapsed && (
                <>
                  <span className="truncate">My Applications</span>
                  {pipelineApplications.length > 0 && (
                    <span className={`ml-auto px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                      activeTab === 'applications'
                        ? 'bg-white/20 text-white'
                        : 'bg-amber-950/60 text-amber-300 border border-amber-500/30'
                    }`}>
                      {pipelineApplications.length}
                    </span>
                  )}
                </>
              )}
            </button>

            {/* My Profile Link */}
            <button
              type="button"
              onClick={() => navigate('/profile')}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-400 hover:text-white hover:bg-[#121a30] transition-colors cursor-pointer ${
                isSidebarCollapsed ? 'justify-center' : ''
              }`}
              title="My Profile"
            >
              <User className="w-4 h-4 shrink-0 text-slate-400" />
              {!isSidebarCollapsed && <span>My Profile</span>}
            </button>
          </div>

          {/* Bottom Sidebar Items */}
          <div className="space-y-1.5 pt-3 border-t border-[#1b2542]">
            <button
              type="button"
              onClick={() => setIsHelpModalOpen(true)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-400 hover:text-white hover:bg-[#121a30] transition-colors cursor-pointer ${
                isSidebarCollapsed ? 'justify-center' : ''
              }`}
              title="Help & Guide"
            >
              <HelpCircle className="w-4 h-4 shrink-0 text-slate-400" />
              {!isSidebarCollapsed && <span>Help &amp; Guide</span>}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-400 hover:text-rose-400 hover:bg-rose-950/40 transition-colors cursor-pointer ${
                isSidebarCollapsed ? 'justify-center' : ''
              }`}
              title="Sign Out"
            >
              <LogOut className="w-4 h-4 shrink-0 text-slate-400" />
              {!isSidebarCollapsed && <span>Sign Out</span>}
            </button>
          </div>
        </aside>

        {/* ================================================================= */}
        {/* MAIN CONTENT AREA */}
        {/* ================================================================= */}
        <main className="flex-1 p-5 sm:p-7 lg:p-8 space-y-7 overflow-y-auto max-w-6xl mx-auto w-full">
          {/* Error Banner with Retry */}
          {dashboardError && !isLoadingTasks && (
            <div className="p-3.5 rounded-xl bg-rose-950/60 border border-rose-500/40 flex items-center justify-between gap-3 text-xs sm:text-sm text-rose-300">
              <div className="flex items-center gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{dashboardError}</span>
              </div>
              <button
                type="button"
                onClick={fetchDashboardData}
                className="px-2.5 py-1 rounded-md bg-rose-900/60 hover:bg-rose-800/80 text-rose-200 font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer border border-rose-700/50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </div>
          )}

          {activeTab === 'overview' && (
          <div key="overview" className="space-y-7 animate-in fade-in slide-in-from-bottom-1 duration-200">
          {/* ============================================================
             YOUR WORK OVERVIEW: PROFESSIONAL ENTERPRISE WORKPLACE HERO
             ============================================================ */}
          <section className="space-y-5">
            {/* Top Welcome Header Container */}
            <div className="p-6 sm:p-7 rounded-2xl bg-[#0b1020]/90 border border-[#24335c]/80 shadow-[0_0_30px_rgba(15,23,42,0.8)] backdrop-blur-xl relative overflow-hidden">
              <div className="absolute top-0 right-0 w-80 h-80 bg-gradient-to-bl from-indigo-500/10 via-transparent to-transparent pointer-events-none" />

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative z-10">
                <div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="text-[11px] font-bold text-indigo-400 tracking-wider uppercase font-sora">
                      Your Work Overview
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-950/60 text-emerald-400 border border-emerald-500/40">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Verified Active Agent
                    </span>
                  </div>
                  <h1 className="text-xl sm:text-2xl font-bold font-sora text-white tracking-tight mt-1.5">
                    Welcome back, {firstName}
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-400 mt-1">
                    Here is your real-time work activity and verified task opportunities.
                  </p>
                </div>

                {/* Primary & Secondary Action Buttons */}
                <div className="flex items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => navigate('/profile')}
                    className="px-3.5 py-2 rounded-xl bg-[#141d36] hover:bg-[#1c294d] border border-[#2b3c6e] text-slate-200 hover:text-white text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer"
                  >
                    <User className="w-3.5 h-3.5 text-indigo-400" />
                    <span>My Profile</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => selectTab('available', 'all')}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#2942d9] to-[#5a6ef0] hover:brightness-110 text-white text-xs font-semibold shadow-[0_0_15px_rgba(70,93,235,0.4)] transition-all flex items-center gap-2 cursor-pointer"
                  >
                    <Briefcase className="w-3.5 h-3.5" />
                    <span>Explore Opportunities</span>
                    <ArrowRight className="w-3.5 h-3.5 ml-0.5" />
                  </button>
                </div>
              </div>

              {/* Profile Completion / Readiness Summary */}
              {agentProfile && agentProfile.readiness_score !== undefined && (
                <div className="mt-5 p-4 rounded-xl bg-[#0e162d] border border-[#232f52] flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
                  <div className="flex items-center gap-3.5 flex-1 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 flex items-center justify-center font-bold text-sm shrink-0">
                      {agentProfile.readiness_score}%
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="font-semibold text-white">Profile Readiness</span>
                        <span className={`px-2 py-0.5 rounded-full font-semibold text-[10px] ${
                          agentProfile.readiness_score >= 75 
                            ? 'bg-emerald-950/60 text-emerald-400 border border-emerald-500/40' 
                            : 'bg-amber-950/60 text-amber-300 border border-amber-500/40'
                        }`}>
                          {agentProfile.readiness_score === 100 ? 'Fully Verified' : `${agentProfile.readiness_score}% Complete`}
                        </span>
                      </div>
                      {/* Animated gradient progress bar */}
                      <div className="w-full bg-[#141c33] rounded-full h-1.5 mt-2 overflow-hidden border border-[#1b2542]">
                        <div 
                          className="bg-gradient-to-r from-[#2942d9] via-[#465deb] to-[#38bdf8] h-full rounded-full transition-all duration-500 shadow-[0_0_10px_rgba(56,189,248,0.5)]"
                          style={{ width: `${Math.min(100, Math.max(5, agentProfile.readiness_score))}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                    {agentProfile.readiness_checks && (
                      <div className="hidden md:flex items-center gap-2 text-[11px]">
                        <button
                          type="button"
                          onClick={() => navigate('/profile?tab=personal')}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border cursor-pointer transition-colors hover:border-indigo-400/60 ${
                            agentProfile.readiness_checks.personal_info
                              ? 'bg-[#09152a] text-emerald-400 border-emerald-500/30'
                              : 'bg-[#151c2e] text-slate-300 border-[#232f52] hover:text-white'
                          }`}
                        >
                          {agentProfile.readiness_checks.personal_info ? <Check className="w-3 h-3 text-emerald-400" /> : '•'} 1. Contact
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate('/profile?tab=experience')}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border cursor-pointer transition-colors hover:border-indigo-400/60 ${
                            agentProfile.readiness_checks.experience
                              ? 'bg-[#09152a] text-emerald-400 border-emerald-500/30'
                              : 'bg-[#151c2e] text-slate-300 border-[#232f52] hover:text-white'
                          }`}
                        >
                          {agentProfile.readiness_checks.experience ? <Check className="w-3 h-3 text-emerald-400" /> : '•'} 2. Experience
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate('/profile?tab=certifications')}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border cursor-pointer transition-colors hover:border-indigo-400/60 ${
                            agentProfile.readiness_checks.certification
                              ? 'bg-[#09152a] text-emerald-400 border-emerald-500/30'
                              : 'bg-[#151c2e] text-slate-300 border-[#232f52] hover:text-white'
                          }`}
                        >
                          {agentProfile.readiness_checks.certification ? <Check className="w-3 h-3 text-emerald-400" /> : '•'} 3. Certifications
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => navigate('/profile')}
                      className="font-semibold text-indigo-400 hover:text-indigo-300 text-xs whitespace-nowrap cursor-pointer transition-colors"
                    >
                      View Profile &rarr;
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Card 1: Available Opportunities */}
              <div className="bg-[#0b1020]/90 rounded-2xl border border-[#24335c]/80 p-5 shadow-[0_0_20px_rgba(15,23,42,0.6)] flex flex-col justify-between hover:border-[#3d528b] transition-all">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                    Available Tasks
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 flex items-center justify-center shrink-0">
                    <Briefcase className="w-4 h-4" />
                  </div>
                </div>
                <div className="mt-3.5">
                  {isLoadingTasks ? (
                    <div className="h-8 bg-[#141d36] rounded-md w-16 animate-pulse" />
                  ) : (
                    <div className="flex items-baseline gap-2">
                      <span className="text-3xl font-bold font-sora text-white tracking-tight">
                        {availableTasks.length}
                      </span>
                      <span className="text-xs text-slate-400 font-medium">
                        opportunities
                      </span>
                    </div>
                  )}
                </div>
                <div className="mt-3 pt-3 border-t border-[#1b2542] flex items-center justify-between text-xs">
                  <span className="text-slate-400 text-[11px]">{availableCount} ready to apply</span>
                  <button
                    type="button"
                    onClick={() => selectTab('available', 'all')}
                    className="font-semibold text-indigo-400 hover:text-indigo-300 cursor-pointer text-xs transition-colors"
                  >
                    View &rarr;
                  </button>
                </div>
              </div>

              {/* Card 2: Applications Under Review */}
              <div className="bg-[#0b1020]/90 rounded-2xl border border-[#24335c]/80 p-5 shadow-[0_0_20px_rgba(15,23,42,0.6)] flex flex-col justify-between hover:border-[#3d528b] transition-all">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                    Under Review
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
                    <Clock className="w-4 h-4" />
                  </div>
                </div>
                <div className="mt-3.5">
                  {isLoadingTasks ? (
                    <div className="h-8 bg-[#141d36] rounded-md w-16 animate-pulse" />
                  ) : (
                    <div className="flex items-baseline gap-2">
                      <span className="text-3xl font-bold font-sora text-white tracking-tight">
                        {underReviewCount}
                      </span>
                      <span className="text-xs text-slate-400 font-medium">
                        in pipeline
                      </span>
                    </div>
                  )}
                </div>
                <div className="mt-3 pt-3 border-t border-[#1b2542] flex items-center justify-between text-xs">
                  <span className="text-slate-400 text-[11px]">Awaiting decision</span>
                  <button
                    type="button"
                    onClick={() => selectTab('applications')}
                    className="font-semibold text-amber-300 hover:text-amber-200 cursor-pointer text-xs transition-colors"
                  >
                    Track &rarr;
                  </button>
                </div>
              </div>

              {/* Card 3: Accepted Work */}
              <div className="bg-[#0b1020]/90 rounded-2xl border border-[#24335c]/80 p-5 shadow-[0_0_20px_rgba(15,23,42,0.6)] flex flex-col justify-between hover:border-[#3d528b] transition-all">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                    Assigned Work
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-4 h-4" />
                  </div>
                </div>
                <div className="mt-3.5">
                  {isLoadingAssignments ? (
                    <div className="h-8 bg-[#141d36] rounded-md w-16 animate-pulse" />
                  ) : (
                    <div className="flex items-baseline gap-2">
                      <span className="text-3xl font-bold font-sora text-white tracking-tight">
                        {acceptedCount}
                      </span>
                      <span className="text-xs text-slate-400 font-medium">
                        active
                      </span>
                    </div>
                  )}
                </div>
                <div className="mt-3 pt-3 border-t border-[#1b2542] flex items-center justify-between text-xs">
                  <span className="text-slate-400 text-[11px]">Confirmed assignments</span>
                  <button
                    type="button"
                    onClick={() => selectTab('assigned')}
                    className="font-semibold text-emerald-400 hover:text-emerald-300 cursor-pointer text-xs transition-colors"
                  >
                    View &rarr;
                  </button>
                </div>
              </div>

              {/* Card 4: Task Qualification */}
              <div className="bg-[#0b1020]/90 rounded-2xl border border-[#24335c]/80 p-5 shadow-[0_0_20px_rgba(15,23,42,0.6)] flex flex-col justify-between hover:border-[#3d528b] transition-all">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                    Task Qualification
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-4 h-4" />
                  </div>
                </div>
                <div className="mt-3.5">
                  {isLoadingTasks ? (
                    <div className="h-8 bg-[#141d36] rounded-md w-16 animate-pulse" />
                  ) : (
                    <div className="flex items-baseline gap-2">
                      <span className="text-3xl font-bold font-sora text-white tracking-tight">
                        {qualifiedCount}
                      </span>
                      <span className="text-xs text-slate-400 font-medium">
                        / {availableTasks.length} tasks qualified for
                      </span>
                    </div>
                  )}
                </div>
                <div className="mt-3 pt-3 border-t border-[#1b2542] flex items-center justify-between text-xs">
                  <span className="font-semibold text-emerald-400 bg-emerald-950/60 px-2.5 py-0.5 rounded-full border border-emerald-500/40 text-[10px]">
                    Verified
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      selectTab(
                        'available',
                        qualifiedCount > 0
                          ? 'eligible'
                          : assessmentNeededCount > 0
                            ? 'assessment_needed'
                            : 'all'
                      )
                    }
                    className="font-semibold text-indigo-400 hover:text-indigo-300 cursor-pointer text-xs transition-colors"
                  >
                    View Tasks &rarr;
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Overview Preview 1: My Assigned Tasks */}
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h2 className="text-lg font-bold font-sora text-white tracking-tight">
                    My Assigned Tasks
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold border bg-emerald-950/60 text-emerald-400 border-emerald-500/40">
                    {activeAssignments.length} Active
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Confirmed assignments selected by a Workforce Officer.
                </p>
              </div>
              <button
                type="button"
                onClick={() => selectTab('assigned')}
                className="text-xs font-semibold text-emerald-400 hover:text-emerald-300 flex items-center gap-1 cursor-pointer shrink-0"
              >
                <span>Open Assigned Tasks</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {isLoadingAssignments ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {[1].map((i) => (
                  <div
                    key={i}
                    className="bg-[#0b1020]/90 rounded-2xl border border-[#24335c]/80 p-5 animate-pulse h-48"
                  />
                ))}
              </div>
            ) : activeAssignments.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {activeAssignments.slice(0, 3).map((asg) => (
                  <AssignedTaskCard key={asg.assignment_id} assignment={asg} />
                ))}
              </div>
            ) : (
              <div className="bg-[#0b1020]/60 rounded-2xl border border-dashed border-[#24335c] p-6 text-center text-xs text-slate-400">
                No active confirmed assignments yet. Confirmed tasks will appear here once a Workforce Officer selects you.
              </div>
            )}
          </section>

          {/* Overview Preview 2: Open Opportunities */}
          <section className="space-y-4 pt-2 border-t border-[#1b2542]/80">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold font-sora text-white tracking-tight">
                  Available Tasks
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Open opportunities you can qualify and apply for ({availableTasks.length} available).
                </p>
              </div>
              <button
                type="button"
                onClick={() => selectTab('available', 'all')}
                className="text-xs font-semibold text-indigo-400 hover:text-indigo-300 flex items-center gap-1 cursor-pointer shrink-0"
              >
                <span>Browse All ({availableTasks.length})</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {isLoadingTasks ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="bg-[#0b1020]/90 rounded-2xl border border-[#24335c]/80 p-5 animate-pulse h-56" />
                ))}
              </div>
            ) : availableTasks.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {availableTasks.slice(0, 3).map((task) => {
                  const isAssessmentPassed = task.exam_status === 'Passed' || task.prerequisites?.assessment_met;
                  const expMet = task.prerequisites?.experience_met !== false;
                  const certMet = task.prerequisites?.certification_met !== false;
                  const examGateMet = !task.exam_required || isAssessmentPassed;
                  const gatesMetCount = [expMet, certMet, examGateMet].filter(Boolean).length;

                  return (
                    <div
                      key={task.task_id || task.id}
                      className="bg-[#0b1020]/90 rounded-2xl border border-[#24335c]/80 p-5 shadow-[0_0_20px_rgba(15,23,42,0.65)] flex flex-col justify-between hover:border-indigo-500/50 transition-all"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <Link
                              to={`/tasks/${task.task_id || task.id}`}
                              className="text-base font-bold font-sora text-white hover:text-indigo-300 leading-snug line-clamp-1 transition-colors block"
                            >
                              {task.title}
                            </Link>
                            <p className="text-xs text-indigo-400/90 font-medium mt-0.5 truncate">
                              {task.category}{task.employer_name ? ` • ${task.employer_name}` : ''}
                            </p>
                          </div>
                          {getTaskStateBadge(task)}
                        </div>
                        <p className="text-xs text-slate-300 mt-2.5 leading-relaxed line-clamp-2">
                          {task.description}
                        </p>
                        <div className="mt-3 pt-2.5 border-t border-[#1b2542] flex items-center justify-between text-[11px]">
                          <span className="text-slate-400">Stage 1 Readiness</span>
                          <span className={`font-semibold ${gatesMetCount === 3 ? 'text-emerald-400' : 'text-amber-300'}`}>
                            {gatesMetCount}/3 Gates Met
                          </span>
                        </div>
                      </div>
                      <div className="pt-3.5 mt-3.5 border-t border-[#1b2542] flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-white truncate">
                          {task.payout || 'Compensation TBD'}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <Link
                            to={`/tasks/${task.task_id || task.id}`}
                            className="text-xs font-semibold text-indigo-400 hover:text-indigo-300 hover:underline"
                          >
                            Details &rarr;
                          </Link>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="bg-[#0b1020]/60 rounded-2xl border border-dashed border-[#24335c] p-6 text-center text-xs text-slate-400">
                No additional open opportunities available right now.
              </div>
            )}
          </section>
          </div>
          )}

          {/* ============================================================
             DEDICATED VIEW: MY ASSIGNED TASKS
             ============================================================ */}
          {activeTab === 'assigned' && (
          <section id="assigned-tasks-section" key="assigned" className="space-y-5 animate-in fade-in slide-in-from-bottom-1 duration-200">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h2 className="text-lg sm:text-xl font-bold font-sora text-white tracking-tight">
                    My Assigned Tasks
                  </h2>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                      activeAssignments.length > 0
                        ? 'bg-emerald-950/60 text-emerald-400 border-emerald-500/40'
                        : 'bg-slate-900/70 text-slate-400 border-slate-700/60'
                    }`}
                  >
                    {activeAssignments.length} Active
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-slate-400 mt-1">
                  Confirmed work assignments selected by a Workforce Officer after verifying all mandatory eligibility requirements.
                </p>
              </div>

              {completedAssignments.length > 0 && (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setAssignmentFilter('active')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                      assignmentFilter === 'active'
                        ? 'bg-emerald-600 text-white shadow-[0_0_12px_rgba(16,185,129,0.35)]'
                        : 'bg-[#0e162d] border border-[#232f52] text-slate-400 hover:text-white'
                    }`}
                  >
                    Active ({activeAssignments.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAssignmentFilter('completed')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                      assignmentFilter === 'completed'
                        ? 'bg-indigo-600 text-white shadow-[0_0_12px_rgba(79,70,229,0.35)]'
                        : 'bg-[#0e162d] border border-[#232f52] text-slate-400 hover:text-white'
                    }`}
                  >
                    Completed ({completedAssignments.length})
                  </button>
                </div>
              )}
            </div>

            {isLoadingAssignments ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {[1, 2].map((i) => (
                  <div
                    key={i}
                    className="bg-[#0b1020]/90 rounded-2xl border border-[#24335c]/80 p-5 sm:p-6 animate-pulse space-y-3"
                  >
                    <div className="h-5 bg-[#141d36] rounded-md w-3/4" />
                    <div className="h-24 bg-[#141d36] rounded-xl w-full" />
                    <div className="h-9 bg-[#141d36] rounded-xl w-44 ml-auto" />
                  </div>
                ))}
              </div>
            ) : displayedAssignments.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {displayedAssignments.map((asg) => (
                  <AssignedTaskCard key={asg.assignment_id} assignment={asg} />
                ))}
              </div>
            ) : (
              <div className="bg-[#0b1020]/60 rounded-2xl border border-dashed border-[#24335c] p-8 sm:p-10 text-center flex flex-col items-center justify-center">
                <div className="w-11 h-11 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center mb-3 border border-emerald-500/20">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <h3 className="text-sm sm:text-base font-bold font-sora text-white mb-1">
                  {assignmentFilter === 'completed'
                    ? 'No completed assignments yet'
                    : 'No confirmed assignments yet'}
                </h3>
                <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
                  {assignmentFilter === 'completed'
                    ? 'Completed assignments signed off by a Workforce Officer will appear here.'
                    : 'Confirmed assignments will appear here once a Workforce Officer reviews your eligible application and formally selects you for a task.'}
                </p>
                {assignmentFilter !== 'completed' && (
                  <button
                    type="button"
                    onClick={() => selectTab('available', 'all')}
                    className="mt-4 px-4 py-2 rounded-xl bg-gradient-to-r from-[#2942d9] to-[#5a6ef0] hover:brightness-110 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all"
                  >
                    <span>Browse Available Tasks</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </section>
          )}

          {/* ============================================================
             DEDICATED VIEW: AVAILABLE TASKS
             ============================================================ */}
          {activeTab === 'available' && (
          <section id="tasks-section" key="available" className="space-y-5 animate-in fade-in slide-in-from-bottom-1 duration-200">
            <div>
              <h2 className="text-lg sm:text-xl font-bold font-sora text-white tracking-tight">
                Available Tasks
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 mt-1">
                Explore open opportunities, track your Stage 1 qualification requirements, and submit applications.
              </p>
            </div>

            {/* Task Filter Tabs */}
            <div className="flex items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setTaskFilter('all')}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    effectiveTaskFilter === 'all'
                      ? 'bg-gradient-to-r from-[#2942d9] to-[#4e64eb] text-white shadow-[0_0_15px_rgba(70,93,235,0.4)]'
                      : 'bg-[#0e162d] border border-[#232f52] text-slate-400 hover:text-white hover:border-[#34487c]'
                  }`}
                >
                  All Opportunities ({availableTasks.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTaskFilter('eligible')}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    effectiveTaskFilter === 'eligible'
                      ? 'bg-gradient-to-r from-[#2942d9] to-[#4e64eb] text-white shadow-[0_0_15px_rgba(70,93,235,0.4)]'
                      : 'bg-[#0e162d] border border-[#232f52] text-slate-400 hover:text-white hover:border-[#34487c]'
                  }`}
                >
                  Ready to Apply ({availableCount})
                </button>
                <button
                  type="button"
                  onClick={() => setTaskFilter('assessment_needed')}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    effectiveTaskFilter === 'assessment_needed'
                      ? 'bg-gradient-to-r from-[#2942d9] to-[#4e64eb] text-white shadow-[0_0_15px_rgba(70,93,235,0.4)]'
                      : 'bg-[#0e162d] border border-[#232f52] text-slate-400 hover:text-white hover:border-[#34487c]'
                  }`}
                >
                  Assessments Needed ({assessmentNeededCount})
                </button>
              </div>
            </div>

            {isLoadingTasks ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="bg-[#0b1020]/90 rounded-2xl border border-[#24335c]/80 p-5 sm:p-6 shadow-xs animate-pulse space-y-3.5">
                    <div className="h-5 bg-[#141d36] rounded-md w-3/4" />
                    <div className="h-3.5 bg-[#141d36] rounded-sm w-full" />
                    <div className="h-3.5 bg-[#141d36] rounded-sm w-2/3" />
                    <div className="h-9 bg-[#141d36] rounded-xl w-full mt-4" />
                  </div>
                ))}
              </div>
            ) : filteredTasks.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {filteredTasks.map((task) => {
                  const isAssessmentPassed = task.exam_status === 'Passed' || task.prerequisites?.assessment_met;
                  const examName = task.exam_name || (task.exam_id === 3 ? 'Customer Support Diagnostic Assessment' : 'VerifyMesh Competency Assessment');
                  const examPassingScore = task.exam_passing_score ?? 70;

                  return (
                    <div 
                      key={task.task_id || task.id} 
                      className="bg-[#0b1020]/90 rounded-2xl border border-[#24335c]/80 p-5 sm:p-6 shadow-[0_0_25px_rgba(15,23,42,0.7)] flex flex-col justify-between hover:border-indigo-500/50 hover:shadow-[0_0_35px_rgba(70,93,235,0.2)] transition-all"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <Link
                              to={`/tasks/${task.task_id || task.id}`}
                              className="text-base font-bold font-sora text-white hover:text-indigo-300 leading-snug line-clamp-1 transition-colors block"
                            >
                              {task.title}
                            </Link>
                            <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                              {task.category && (
                                <span className="text-xs text-indigo-400/90 font-medium">{task.category}</span>
                              )}
                              {task.employer_name && (
                                <span className="text-[11px] text-slate-400 font-medium">
                                  &bull; {task.employer_name}
                                </span>
                              )}
                            </div>
                          </div>
                          {getTaskStateBadge(task)}
                        </div>

                        <p className="text-xs text-slate-300 mt-2.5 leading-relaxed line-clamp-2">
                          {task.description}
                        </p>

                        {/* Task-Driven Assessment Topic Box */}
                        <div className={`mt-4 p-3 rounded-xl border text-xs ${
                          isAssessmentPassed 
                            ? 'bg-emerald-950/20 border-emerald-500/30' 
                            : 'bg-[#0e162d] border-[#232f52]'
                        }`}>
                          <div className="flex items-center justify-between text-[10px] font-semibold text-slate-400 mb-2">
                            <span className="uppercase tracking-wider text-indigo-400 font-bold">
                              Required Qualification {task.required_topics?.length > 1 ? `(${task.required_topics.length} Topics)` : 'Assessment'}
                            </span>
                            <span className="text-slate-400">
                              {task.topics_total ? `${task.topics_passed_count || 0}/${task.topics_total} Passed` : '5 Questions'}
                            </span>
                          </div>

                          {task.required_topics && task.required_topics.length > 0 ? (
                            <div className="space-y-1.5">
                              {task.required_topics.map(rt => (
                                <div key={rt.topic_id} className="flex items-center justify-between gap-2">
                                  <span className="font-medium text-slate-200 truncate text-[11px]" title={rt.name || rt.topic_name}>
                                    {rt.name || rt.topic_name}
                                  </span>
                                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${
                                    rt.status === 'Passed'
                                      ? 'bg-emerald-950/60 text-emerald-400 border-emerald-500/40'
                                      : rt.status === 'Failed'
                                      ? 'bg-rose-950/60 text-rose-400 border-rose-500/40'
                                      : 'bg-amber-950/60 text-amber-300 border-amber-500/40'
                                  }`}>
                                    {rt.status === 'Passed'
                                      ? `✓ Passed (${rt.latest_score ?? rt.score ?? 0}%)`
                                      : rt.status === 'Failed'
                                      ? `✗ Failed (${rt.latest_score ?? rt.score ?? 0}%)`
                                      : `Needed (≥${rt.passing_threshold ?? rt.passing_score ?? 70}%)`}
                                  </span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-slate-200 truncate text-xs" title={examName}>
                                {examName}
                              </span>
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${
                                isAssessmentPassed
                                  ? 'bg-emerald-950/60 text-emerald-400 border-emerald-500/40'
                                  : task.exam_status === 'Failed'
                                  ? 'bg-rose-950/60 text-rose-400 border-rose-500/40'
                                  : 'bg-amber-950/60 text-amber-300 border-amber-500/40'
                              }`}>
                                {isAssessmentPassed 
                                  ? (task.exam_score !== null && task.exam_score !== undefined ? `✓ Passed (${task.exam_score}%)` : '✓ Passed') 
                                  : task.exam_status === 'Failed'
                                  ? `✗ Failed (${task.exam_score}%)`
                                  : `Needed (≥${examPassingScore}%)`}
                              </span>
                            </div>
                          )}
                        </div>

                        {/* 3-Step Stage 1 Eligibility Checklist + One-Click Remediation */}
                        {(() => {
                          const expMet = task.prerequisites?.experience_met !== false;
                          const certMet = task.prerequisites?.certification_met !== false;
                          const examGateMet = !task.exam_required || isAssessmentPassed;
                          const gatesMetCount = [expMet, certMet, examGateMet].filter(Boolean).length;
                          const isAttemptLocked = task.state === 'Attempt Limit Reached';

                          return (
                            <div className="mt-3.5 pt-3 border-t border-[#1b2542] space-y-2 text-[11px]">
                              <div className="flex items-center justify-between">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                  Stage 1 Eligibility Checklist
                                </span>
                                <span className={`font-semibold text-[10px] px-2 py-0.5 rounded-full border ${
                                  gatesMetCount === 3
                                    ? 'bg-emerald-950/60 text-emerald-400 border-emerald-500/40'
                                    : 'bg-amber-950/50 text-amber-300 border-amber-500/30'
                                }`}>
                                  {gatesMetCount}/3 Gates Met
                                </span>
                              </div>

                              {/* Step 1: Verified Experience */}
                              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0e162d] border border-[#1e2a4a]">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  {expMet ? (
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                  ) : (
                                    <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                                  )}
                                  <span className="text-slate-300 truncate">
                                    1. Experience:{' '}
                                    <strong className="text-white">
                                      {task.minimum_experience_months ? `${task.minimum_experience_months} mos min` : 'None required'}
                                    </strong>
                                  </span>
                                </div>
                                {expMet ? (
                                  <span className="text-[10px] font-semibold text-emerald-400 shrink-0">Met</span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => navigate('/profile?tab=experience')}
                                    className="px-2 py-0.5 rounded bg-indigo-500/20 hover:bg-indigo-500/35 text-indigo-300 border border-indigo-500/40 text-[10px] font-semibold shrink-0 cursor-pointer transition-colors"
                                  >
                                    Add Experience &rarr;
                                  </button>
                                )}
                              </div>

                              {/* Step 2: Verified Certification */}
                              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0e162d] border border-[#1e2a4a]">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  {certMet ? (
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                  ) : (
                                    <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                                  )}
                                  <span className="text-slate-300 truncate" title={task.required_certification || 'None required'}>
                                    2. Cert:{' '}
                                    <strong className="text-white">
                                      {task.required_certification || 'None required'}
                                    </strong>
                                  </span>
                                </div>
                                {certMet ? (
                                  <span className="text-[10px] font-semibold text-emerald-400 shrink-0">Met</span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => navigate('/profile?tab=certifications')}
                                    className="px-2 py-0.5 rounded bg-indigo-500/20 hover:bg-indigo-500/35 text-indigo-300 border border-indigo-500/40 text-[10px] font-semibold shrink-0 cursor-pointer transition-colors"
                                  >
                                    Upload Cert &rarr;
                                  </button>
                                )}
                              </div>

                              {/* Step 3: Competency Assessment */}
                              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0e162d] border border-[#1e2a4a]">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  {examGateMet ? (
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                  ) : (
                                    <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                  )}
                                  <span className="text-slate-300 truncate">
                                    3. Assessment:{' '}
                                    <strong className="text-white">
                                      {!task.exam_required
                                        ? 'Not required'
                                        : task.topics_total
                                        ? `${task.topics_passed_count || 0}/${task.topics_total} passed`
                                        : 'Required'}
                                    </strong>
                                  </span>
                                </div>
                                {examGateMet ? (
                                  <span className="text-[10px] font-semibold text-emerald-400 shrink-0">Passed</span>
                                ) : isAttemptLocked ? (
                                  <span className="text-[10px] font-semibold text-rose-400 shrink-0">Locked</span>
                                ) : !expMet || !certMet ? (
                                  <span className="text-[10px] text-slate-400 shrink-0">Complete Steps 1–2 first</span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => openAssessmentForTask(task)}
                                    className="px-2 py-0.5 rounded bg-indigo-500/20 hover:bg-indigo-500/35 text-indigo-300 border border-indigo-500/40 text-[10px] font-semibold shrink-0 cursor-pointer transition-colors"
                                  >
                                    Take Exam &rarr;
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })()}

                        {task.blocking_reason && !task.can_apply && (!task.application_status || task.application_status === 'Not Applied') && (() => {
                          const lockedTopic = task.required_topics?.find(rt => rt.status !== 'Passed') || task.required_topics?.[0];
                          const latestRetake = lockedTopic
                            ? retakeRequests.find(rr => rr.topic_id === lockedTopic.topic_id)
                            : null;
                          const isAttemptLocked = task.state === 'Attempt Limit Reached' && lockedTopic;

                          return (
                            <div className="mt-3 p-2.5 rounded-xl bg-amber-950/40 border border-amber-500/30 text-[11px] text-amber-300 leading-snug space-y-2">
                              <div className="flex items-start gap-2">
                                <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                                <span>{task.blocking_reason}</span>
                              </div>

                              {isAttemptLocked && (
                                <div className="pt-1.5 border-t border-amber-500/20 flex items-center justify-between gap-2 flex-wrap">
                                  {latestRetake?.status === 'PENDING' ? (
                                    <span className="px-2 py-0.5 rounded-md bg-indigo-950/70 text-indigo-300 border border-indigo-500/30 text-[10px] font-semibold">
                                      Retake Request Pending Review
                                    </span>
                                  ) : (
                                    <>
                                      {latestRetake?.status === 'DENIED' && (
                                        <span className="text-[10px] text-rose-300">
                                          Previous request denied{latestRetake.review_notes ? `: ${latestRetake.review_notes}` : ''}
                                        </span>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setRetakeError(null);
                                          setRetakeReason('');
                                          setRetakeModal({
                                            isOpen: true,
                                            topicId: lockedTopic.topic_id,
                                            topicName: lockedTopic.name || lockedTopic.topic_name || 'Assessment Topic',
                                          });
                                        }}
                                        className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/40 text-[11px] font-semibold cursor-pointer transition-colors"
                                      >
                                        Request Retake
                                      </button>
                                    </>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </div>

                      <div className="pt-3.5 flex items-center justify-between border-t border-[#1b2542] mt-4">
                        <div>
                          <span className="text-sm font-bold text-white block">
                            {task.payout || 'Compensation TBD'}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {task.work_arrangement || 'Remote'}
                            {task.location ? ` • ${task.location}` : ''}
                          </span>
                        </div>

                        <div className="flex items-center gap-2.5">
                          <Link
                            to={`/tasks/${task.task_id || task.id}`}
                            className="text-xs font-semibold text-indigo-400 hover:text-indigo-300 hover:underline transition-colors"
                          >
                            Details
                          </Link>
                          {task.state === 'Assessment Needed' ? (
                            <button
                              type="button"
                              onClick={() => openAssessmentForTask(task)}
                              className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-[#2942d9] to-[#5a6ef0] hover:brightness-110 text-white font-semibold text-xs shadow-[0_0_15px_rgba(70,93,235,0.4)] flex items-center gap-1 cursor-pointer transition-all"
                            >
                              <span>Take Assessment</span>
                              <ArrowRight className="w-3 h-3 ml-0.5" />
                            </button>
                          ) : task.state === 'Ready to Apply' || task.can_apply ? (
                            <button
                              type="button"
                              onClick={() => openTaskModal(task)}
                              className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 hover:brightness-110 text-white font-semibold text-xs shadow-[0_0_15px_rgba(16,185,129,0.35)] flex items-center gap-1 cursor-pointer transition-all"
                            >
                              <span>Apply Now</span>
                              <ArrowRight className="w-3 h-3 ml-0.5" />
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="bg-[#0b1020]/50 rounded-2xl border border-dashed border-[#24335c] p-10 sm:p-12 text-center shadow-[0_0_20px_rgba(15,23,42,0.4)] flex flex-col items-center justify-center">
                <div className="w-12 h-12 rounded-xl bg-indigo-500/10 text-indigo-400 flex items-center justify-center mb-3 border border-indigo-500/20 shadow-xs">
                  <Briefcase className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold font-sora text-white mb-1">
                  No opportunities match your filter
                </h3>
                <p className="text-xs text-slate-400 max-w-sm mx-auto leading-relaxed">
                  Try switching back to 'All Opportunities' to view all available tasks.
                </p>
              </div>
            )}
          </section>
          )}

          {/* ============================================================
             DEDICATED VIEW: MY APPLICATIONS (PIPELINE & OUTCOMES)
             ============================================================ */}
          {activeTab === 'applications' && (
          <section id="applications-section" key="applications" className="space-y-5 animate-in fade-in slide-in-from-bottom-1 duration-200">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg sm:text-xl font-bold font-sora text-white tracking-tight">
                  My Applications
                </h2>
                <p className="text-xs sm:text-sm text-slate-400 mt-1">
                  Track submitted applications, Workforce Officer shortlists, and live verification schedules.
                </p>
              </div>
              <button
                type="button"
                onClick={() => selectTab('available', 'all')}
                className="px-3.5 py-2 rounded-xl bg-[#141d36] hover:bg-[#1c294d] border border-[#2b3c6e] text-slate-200 hover:text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
              >
                <span>Browse Available Tasks</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {assignedApplications.length > 0 && (
              <div className="p-4 rounded-2xl bg-emerald-950/25 border border-emerald-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2.5 text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    <strong className="text-white">{assignedApplications.length} application(s)</strong> progressed to confirmed assignments and are managed in <strong className="text-emerald-300">My Assigned Tasks</strong>.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => selectTab('assigned')}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                >
                  <span>View Assigned Tasks</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {pipelineApplications.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {pipelineApplications.map((app) => {
                  const isShortlisted = app.status === 'Shortlisted';
                  const isRejected = app.status === 'Rejected';
                  const isUnderReview = app.status === 'Under Review';

                  return (
                    <div
                      key={app.application_id}
                      className={`bg-[#0b1020]/90 rounded-2xl border p-5 sm:p-6 shadow-[0_0_25px_rgba(15,23,42,0.7)] flex flex-col justify-between transition-all ${
                        isShortlisted
                          ? 'border-indigo-500/50 bg-gradient-to-br from-[#0b1020] to-indigo-950/20'
                          : isRejected
                          ? 'border-rose-500/50 bg-gradient-to-br from-[#0b1020] to-rose-950/20'
                          : 'border-[#24335c]/80 hover:border-[#3d528b]'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <Link
                              to={`/tasks/${app.task_id}`}
                              className="text-base font-bold font-sora text-white hover:text-indigo-300 leading-snug line-clamp-1 transition-colors block"
                            >
                              {app.task_name}
                            </Link>
                            <span className="text-xs text-indigo-400/90 font-medium">
                              {app.category_name}{app.employer_name ? ` • ${app.employer_name}` : ''} &bull; {app.work_arrangement || 'Remote'}
                            </span>
                          </div>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold border flex items-center gap-1 shrink-0 ${
                              isShortlisted
                                ? 'bg-indigo-950/60 text-indigo-300 border-indigo-500/40'
                                : isRejected
                                ? 'bg-rose-950/60 text-rose-400 border-rose-500/40'
                                : isUnderReview
                                ? 'bg-amber-950/60 text-amber-300 border-amber-500/40'
                                : 'bg-slate-900/60 text-slate-400 border-slate-700/60'
                            }`}
                          >
                            {isRejected && <XCircle className="w-3 h-3 text-rose-400" />}
                            {app.status}
                          </span>
                        </div>

                        <div className="mt-4 p-3 rounded-xl bg-[#0e162d] border border-[#232f52] space-y-1.5 text-xs text-slate-300">
                          <div className="flex items-center justify-between">
                            <span className="text-slate-400 font-medium text-[11px]">Compensation:</span>
                            <span className="font-semibold text-white text-xs">{app.payout}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-400 font-medium text-[11px]">Applied:</span>
                            <span className="text-slate-300 font-medium text-xs">
                              {formatDateDisplay(app.applied_at)}
                            </span>
                          </div>
                          {app.notes && (
                            <div className="pt-2 border-t border-[#1e2a4a] mt-1.5">
                              <span className="text-slate-400 font-medium text-[11px] block">Your Note:</span>
                              <span className="text-slate-300 italic block mt-0.5 text-xs">&ldquo;{app.notes}&rdquo;</span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="mt-4 pt-3 border-t border-[#1b2542] text-xs space-y-2">
                        {app.live_check_status === 'SCHEDULED' && !isRejected && (
                          <div className="p-3 rounded-xl bg-amber-950/30 text-amber-200 border border-amber-500/40 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold flex items-center gap-1.5 text-amber-300">
                                <Video className="w-3.5 h-3.5 shrink-0" />
                                Live Verification Scheduled
                              </span>
                              <span className="text-[11px] text-amber-200/80">
                                {app.live_check_scheduled_at ? new Date(app.live_check_scheduled_at).toLocaleString() : 'TBD'}
                              </span>
                            </div>
                            {app.live_check_notes && (
                              <p className="text-[11px] text-slate-300">{app.live_check_notes}</p>
                            )}
                            {app.live_check_meeting_url && (
                              <a
                                href={app.live_check_meeting_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs transition-colors"
                              >
                                <span>Join Live Check</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        )}
                        {app.live_check_status === 'PASSED' && !isRejected && (
                          <div className="p-2.5 rounded-xl bg-emerald-950/30 text-emerald-300 font-medium flex items-center gap-2 border border-emerald-500/30 text-xs">
                            <Video className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <span>Live Verification Passed — awaiting final task assignment.</span>
                          </div>
                        )}
                        {isShortlisted ? (
                          <div className="p-2.5 rounded-xl bg-indigo-950/40 text-indigo-300 font-medium flex items-center gap-2 border border-indigo-500/30 text-xs">
                            <Star className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                            <span>Shortlisted by Workforce Officer — provisional selection under final review.</span>
                          </div>
                        ) : isRejected ? (
                          <div className="p-2.5 rounded-xl bg-rose-950/40 text-rose-300 font-medium flex items-center gap-2 border border-rose-500/30 text-xs">
                            <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                            <span>Application was not selected for this opening.</span>
                          </div>
                        ) : (
                          <div className="p-2.5 rounded-xl bg-[#0e162d] text-slate-300 font-medium flex items-center gap-2 border border-[#232f52] text-xs">
                            <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>Application under review by Workforce Officer.</span>
                          </div>
                        )}

                        <div className="pt-1 flex justify-end">
                          <Link
                            to={`/tasks/${app.task_id}`}
                            className="text-xs font-semibold text-indigo-400 hover:text-indigo-300 inline-flex items-center gap-1 hover:underline"
                          >
                            <span>View Opportunity Details</span>
                            <ArrowRight className="w-3 h-3" />
                          </Link>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="bg-[#0b1020]/50 rounded-2xl border border-dashed border-[#24335c] p-10 sm:p-12 text-center shadow-[0_0_20px_rgba(15,23,42,0.4)] flex flex-col items-center justify-center">
                <div className="w-12 h-12 rounded-xl bg-indigo-500/10 text-indigo-400 flex items-center justify-center mb-3 border border-indigo-500/20 shadow-xs">
                  <Clock className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold font-sora text-white mb-1">
                  {assignedApplications.length > 0
                    ? 'No pending applications in pipeline'
                    : 'No submitted applications yet'}
                </h3>
                <p className="text-xs text-slate-400 max-w-sm mx-auto leading-relaxed">
                  Browse open opportunities under Available Tasks and submit applications once your prerequisites are satisfied.
                </p>
                <button
                  type="button"
                  onClick={() => selectTab('available', 'all')}
                  className="mt-4 px-4 py-2 rounded-xl bg-gradient-to-r from-[#2942d9] to-[#5a6ef0] hover:brightness-110 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all"
                >
                  <span>Browse Available Tasks</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </section>
          )}
        </main>
      </div>

      {/* Modals */}
      <CompetencyDetailsModal
        isOpen={isDetailsModalOpen}
        onClose={() => setIsDetailsModalOpen(false)}
        prediction={predictionData}
        formData={formData}
        onOpenAssessment={() => openAssessmentForTask()}
      />

      <TaskModal
        isOpen={isTaskModalOpen}
        onClose={() => setIsTaskModalOpen(false)}
        task={selectedTask}
        onOpenAssessment={(t) => openAssessmentForTask(t || selectedTask)}
        onOpenFullDetails={(id) => navigate(`/tasks/${id}`)}
        onApplySuccess={handleApplySuccess}
        onNavigateProfile={(tab) => {
          setIsTaskModalOpen(false);
          navigate(`/profile?tab=${tab}`);
        }}
      />

      <HelpModal
        isOpen={isHelpModalOpen}
        onClose={() => setIsHelpModalOpen(false)}
      />

      {retakeModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="w-full max-w-md bg-[#0d1428] rounded-2xl shadow-2xl border border-[#2b3a67] p-6 text-white space-y-4">
            <div>
              <h3 className="text-base font-bold font-sora text-white">Request Assessment Retake</h3>
              <p className="text-xs text-slate-400 mt-1">
                Topic: <strong className="text-indigo-300">{retakeModal.topicName}</strong>
              </p>
            </div>
            <form onSubmit={handleSubmitRetakeRequest} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Reason / Appeal Details <span className="text-rose-400">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={10}
                  value={retakeReason}
                  onChange={(e) => setRetakeReason(e.target.value)}
                  placeholder="Explain any technical issue or reason for requesting an extra attempt (min 10 characters)..."
                  className="w-full px-3 py-2 rounded-xl bg-[#080d1c] border border-[#232f52] text-xs text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
              {retakeError && (
                <p className="text-xs text-rose-400">{retakeError}</p>
              )}
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRetakeModal({ isOpen: false, topicId: null, topicName: '' })}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingRetake}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-blue-600 to-indigo-600 text-white cursor-pointer disabled:opacity-50"
                >
                  {isSubmittingRetake ? 'Sending...' : 'Submit Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
