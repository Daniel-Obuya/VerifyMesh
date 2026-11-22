import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  AlertTriangle,
  Briefcase
} from 'lucide-react';
import { competencyService } from '../services/competencyService';
import { useAuth } from '../context/AuthContext';

export const AssessmentResultsPage = () => {
  const { attemptId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [attemptData, setAttemptData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  const [isApplying, setIsApplying] = useState(false);
  const [applicationSuccess, setApplicationSuccess] = useState(null);
  const [applicationError, setApplicationError] = useState(null);

  const rawName = user?.fullName || user?.username || 'Candidate';
  const cleanName = rawName.replace(/\s*\(Verified\)/gi, '').trim();
  const userInitials = cleanName
    ? cleanName.split(' ').filter(Boolean).map(n => n[0]).join('').substring(0, 2).toUpperCase()
    : 'CA';

  useEffect(() => {
    let isMounted = true;

    const fetchAttempt = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await competencyService.getAttemptDetails(attemptId);
        if (res?.success && res.data) {
          if (isMounted) setAttemptData(res.data);
        } else {
          throw new Error(res?.error || 'Assessment attempt not found.');
        }
      } catch (err) {
        console.error('Error fetching attempt details:', err);
        if (isMounted) {
          setError(err?.data?.error || err?.message || 'Failed to retrieve assessment results.');
        }
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    if (attemptId) {
      fetchAttempt();
    } else {
      setIsLoading(false);
      setError('Invalid attempt ID.');
    }

    return () => {
      isMounted = false;
    };
  }, [attemptId]);

  const handleApply = async (taskId) => {
    setIsApplying(true);
    setApplicationError(null);
    try {
      const res = await competencyService.applyForTask(taskId);
      if (res?.success) {
        setApplicationSuccess('Your application was submitted successfully!');
        const refRes = await competencyService.getAttemptDetails(attemptId);
        if (refRes?.success && refRes.data) {
          setAttemptData(refRes.data);
        }
      } else {
        setApplicationError(res?.error || 'Failed to submit application.');
      }
    } catch (err) {
      console.error('Apply error:', err);
      setApplicationError(err?.data?.error || err?.message || 'Error submitting application.');
    } finally {
      setIsApplying(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#070b14] text-[#e8ebf7] flex items-center justify-center font-sans relative selection:bg-[#5a69f0]/40 selection:text-white">
        <div className="fixed inset-0 pointer-events-none z-0">
          <div className="absolute top-0 left-1/4 w-[600px] h-[400px] bg-indigo-600/6 blur-[140px] rounded-full" />
          <div className="absolute top-1/3 right-10 w-[500px] h-[350px] bg-blue-500/5 blur-[130px] rounded-full" />
        </div>
        <div className="text-center space-y-3 relative z-10">
          <div className="w-10 h-10 border-3 border-indigo-500 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-semibold text-slate-400">Retrieving evaluated results...</p>
        </div>
      </div>
    );
  }

  if (error || !attemptData) {
    return (
      <div className="min-h-screen bg-[#070b14] text-[#e8ebf7] flex items-center justify-center font-sans p-4 relative selection:bg-[#5a69f0]/40 selection:text-white">
        <div className="fixed inset-0 pointer-events-none z-0">
          <div className="absolute top-0 left-1/4 w-[600px] h-[400px] bg-indigo-600/6 blur-[140px] rounded-full" />
          <div className="absolute top-1/3 right-10 w-[500px] h-[350px] bg-blue-500/5 blur-[130px] rounded-full" />
        </div>
        <div className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-8 max-w-md w-full text-center space-y-4 shadow-xl relative z-10">
          <div className="w-12 h-12 rounded-full bg-rose-950/60 border border-rose-500/40 text-rose-400 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold font-sora text-white">Unable to Load Results</h2>
          <p className="text-xs text-slate-400">{error || 'Attempt records could not be found.'}</p>
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="w-full py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-xs font-semibold rounded-xl shadow-lg shadow-indigo-600/20 transition-all cursor-pointer"
          >
            Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  const {
    topic_id,
    topic_name,
    task_id,
    task_title,
    status: attemptStatus,
    score,
    passed,
    passing_score,
    subscores = {},
    prediction = {},
    task_eligibility = null
  } = attemptData;

  const isCompletedAttempt = attemptStatus === 'SUBMITTED' || attemptStatus === 'COMPLETED' || score !== null;
  const hasScore = score !== null && score !== undefined;
  const formattedScore = hasScore ? `${score}%` : 'Not Assessed';

  // ML Competency Evaluation: strictly reflect backend response without fabricating defaults
  const competencyLabel = prediction?.competency_label || 'Not Evaluated';
  const decisionLabel = prediction?.decision_label || 'Not Available';
  const hasConfidence = prediction?.confidence !== null && prediction?.confidence !== undefined;
  const confidenceDisplay = hasConfidence ? `${prediction.confidence}%` : 'Not Recorded';

  // Build task-specific topic scores (or assessed topic score if no task)
  const requiredTopics = task_eligibility?.required_topics || [];
  const passedTopicCount = requiredTopics.filter(rt => rt.status === 'Passed').length;
  const mandatoryTopics = requiredTopics.filter(rt => rt.is_mandatory !== false);
  const mandatoryPassedCount = mandatoryTopics.filter(rt => rt.status === 'Passed').length;

  const normalizeTopicStatus = (rawStatus) => {
    if (rawStatus === 'Passed' || rawStatus === 'Failed' || rawStatus === 'Not Required') return rawStatus;
    if (rawStatus === 'Needed' || !rawStatus) return 'Not Started';
    return rawStatus;
  };

  // Subscore rows for Card 2: only display categories configured for the relevant task (or recorded subscores for general assessments)
  const mlTopicRows = requiredTopics.length > 0
    ? requiredTopics.map((rt) => ({
        key: rt.topic_id || rt.name,
        label: rt.name || rt.topic_name,
        value: rt.latest_score !== null && rt.latest_score !== undefined ? `${rt.latest_score}%` : 'Not Assessed',
      }))
    : [
        {
          key: 'assessed_topic',
          label: topic_name || 'Assessed Topic',
          value: hasScore ? `${score}%` : 'Not Assessed',
        },
        ...(subscores.communication_score !== undefined && subscores.communication_score !== null
          ? [{ key: 'comm', label: 'Communication', value: `${subscores.communication_score}%` }]
          : []),
        ...(subscores.product_knowledge_score !== undefined && subscores.product_knowledge_score !== null
          ? [{ key: 'prod', label: 'Product Knowledge', value: `${subscores.product_knowledge_score}%` }]
          : []),
        ...(subscores.sales_skill_score !== undefined && subscores.sales_skill_score !== null
          ? [{ key: 'sales', label: 'Sales Skill', value: `${subscores.sales_skill_score}%` }]
          : []),
        ...(subscores.customer_service_score !== undefined && subscores.customer_service_score !== null
          ? [{ key: 'cs', label: 'Customer Service', value: `${subscores.customer_service_score}%` }]
          : []),
      ].slice(0, 4);

  const prereqs = task_eligibility?.prerequisites || {};
  const noPositionsLeft =
    task_eligibility &&
    ((typeof task_eligibility.remaining_positions === 'number' && task_eligibility.remaining_positions <= 0) ||
      (task_eligibility.task_status && task_eligibility.task_status !== 'ACTIVE'));

  return (
    <div className="min-h-screen bg-[#070b14] text-[#e8ebf7] flex flex-col font-sans relative selection:bg-[#5a69f0]/40 selection:text-white">
      {/* Ambient background glows */}
      <div className="fixed inset-0 pointer-events-none z-0">
        <div className="absolute top-0 left-1/4 w-[600px] h-[400px] bg-indigo-600/6 blur-[140px] rounded-full" />
        <div className="absolute top-1/3 right-10 w-[500px] h-[350px] bg-blue-500/5 blur-[130px] rounded-full" />
      </div>

      {/* Top Header */}
      <header className="h-16 bg-[#080d1a]/95 border-b border-[#1b2542] px-4 sm:px-8 flex items-center justify-between shrink-0 sticky top-0 z-30 backdrop-blur-md">
        <div className="flex items-center gap-3 sm:gap-4">
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-300 hover:text-white bg-[#151f38]/60 hover:bg-[#151f38] border border-[#1e2a4a] transition-all cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Dashboard</span>
          </button>

          <div className="h-5 w-px bg-[#1b2542] hidden sm:block" />

          <div className="flex items-center gap-2.5 text-white select-none">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#4b5bd8] to-[#6f7dff] flex items-center justify-center p-1.5 shadow-lg shadow-indigo-500/25 shrink-0">
              <svg viewBox="0 0 28 28" fill="none" className="w-full h-full text-white">
                <path d="M6 8V18C6 20.2091 7.79086 22 10 22H20" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                <path d="M10 17L15 13L21 16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                <circle cx="10" cy="17" r="2.2" fill="currentColor" />
                <circle cx="15" cy="13" r="2.2" fill="currentColor" />
                <circle cx="21" cy="16" r="2.2" fill="currentColor" />
              </svg>
            </div>
            <div>
              <span className="font-sora text-sm sm:text-base font-bold text-white tracking-tight block">
                VerifyMesh
              </span>
              <span className="text-[10px] font-semibold tracking-wider text-indigo-400 uppercase block -mt-1">
                Assessment Report
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {task_id && (
            <button
              type="button"
              onClick={() => navigate(`/agent/assessment/${task_id}`)}
              className="text-xs font-semibold text-indigo-400 hover:text-indigo-300 transition-colors hidden sm:flex items-center gap-1 cursor-pointer"
            >
              <span>View Task Requirements</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}

          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 text-white font-bold text-xs flex items-center justify-center shadow-xs">
            {userInitials}
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 py-8 px-4 sm:px-6 lg:px-8 max-w-5xl w-full mx-auto space-y-6 relative z-10">
        {/* Outcome Banner */}
        <div className={`p-6 sm:p-7 rounded-2xl border shadow-xl flex flex-col sm:flex-row items-center sm:items-start gap-5 ${
          !isCompletedAttempt
            ? 'bg-gradient-to-br from-slate-900/60 via-[#0b1020] to-[#080d1a] border-slate-600/40'
            : passed
            ? 'bg-gradient-to-br from-emerald-950/40 via-[#0b1020] to-[#080d1a] border-emerald-500/40'
            : 'bg-gradient-to-br from-amber-950/40 via-[#0b1020] to-[#080d1a] border-amber-500/40'
        }`}>
          <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shrink-0 shadow-lg ${
            !isCompletedAttempt
              ? 'bg-slate-900/80 text-slate-300 border border-slate-600/40'
              : passed
              ? 'bg-emerald-950/80 text-emerald-400 border border-emerald-500/40 shadow-emerald-500/10'
              : 'bg-amber-950/80 text-amber-400 border border-amber-500/40 shadow-amber-500/10'
          }`}>
            {passed && isCompletedAttempt ? <CheckCircle2 className="w-7 h-7" /> : <AlertTriangle className="w-7 h-7" />}
          </div>

          <div className="space-y-2 text-center sm:text-left flex-1">
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
              <span className={`text-xs font-bold px-3 py-0.5 rounded-full border ${
                !isCompletedAttempt
                  ? 'bg-slate-900/70 text-slate-300 border-slate-600/40'
                  : passed
                  ? 'bg-emerald-950/60 text-emerald-400 border-emerald-500/40'
                  : 'bg-amber-950/60 text-amber-300 border-amber-500/40'
              }`}>
                {!isCompletedAttempt
                  ? `Assessment ${attemptStatus || 'Incomplete'}`
                  : passed
                  ? 'Topic Assessment Passed'
                  : 'Passing Threshold Not Reached'}
              </span>
              <span className="text-xs text-slate-400 font-medium">
                Topic: <strong className="text-white">{topic_name}</strong>
              </span>
            </div>

            <h1 className="text-xl sm:text-2xl font-bold font-sora text-white tracking-tight">
              {isCompletedAttempt
                ? `Score: ${formattedScore} • ${passed ? 'Threshold Satisfied' : 'Below Threshold'}`
                : `Assessment Incomplete (${attemptStatus || 'Not Submitted'})`}
            </h1>

            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-2xl">
              {!isCompletedAttempt ? (
                <span>
                  This assessment attempt was not completed ({attemptStatus}). No score was recorded. You can start a new attempt when ready.
                </span>
              ) : passed ? (
                <span>
                  Your assessment result met the required standard of &ge;{passing_score}% and has been recorded in your competency profile. Assessment performance is considered when determining eligibility for matching tasks, subject to their individual requirements.
                </span>
              ) : (
                <span>
                  Your score of {formattedScore} was below the required threshold of &ge;{passing_score}%. Review the topic requirements below and retake the assessment when ready.
                </span>
              )}
            </p>
          </div>
        </div>

        {/* =========================================================================
           3-STAGE EVALUATION CARDS
           1. Assessment Result (Authoritative Score)
           2. ML Competency Evaluation (Stage 2 Advisory)
           3. Task Eligibility (Authoritative Deterministic Rules Engine)
           ========================================================================= */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {/* STAGE 1: ASSESSMENT RESULT */}
          <div className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-5 sm:p-6 shadow-xl flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider gap-2">
                <span className="text-indigo-400">1. Assessment Result</span>
                <span className={!isCompletedAttempt ? 'text-slate-400' : passed ? 'text-emerald-400' : 'text-amber-400'}>
                  {!isCompletedAttempt ? 'Incomplete' : passed ? 'Passed' : 'Failed'}
                </span>
              </div>

              <div>
                <span className="text-2xl sm:text-3xl font-bold font-sora text-white">{formattedScore}</span>
                <span className="text-xs text-slate-400 block mt-0.5">
                  Required Threshold: &ge;{passing_score}%
                </span>
              </div>

              <div className="p-3 rounded-xl bg-[#080d1a]/80 border border-[#1b2542] space-y-2 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400">Topic Assessed:</span>
                  <span className="font-semibold text-white text-right">{topic_name}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400">Grading Source:</span>
                  <span className="font-semibold text-white text-right">Server Evaluated</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400">Assessment Record:</span>
                  <span className={`font-semibold text-right ${!isCompletedAttempt ? 'text-slate-400' : passed ? 'text-emerald-400' : 'text-amber-400'}`}>
                    {!isCompletedAttempt ? 'Incomplete' : passed ? 'Recorded' : 'Retake Available'}
                  </span>
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-[#1b2542]">
              {!isCompletedAttempt || !passed ? (
                <button
                  type="button"
                  onClick={() => navigate(`/agent/assessment/${task_id || 'general'}?topicId=${topic_id}`)}
                  className="w-full py-2 bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-500 hover:to-amber-600 text-white font-semibold text-xs rounded-xl shadow-md shadow-amber-600/20 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{isCompletedAttempt ? 'Retake Topic Assessment' : 'Start New Attempt'}</span>
                </button>
              ) : (
                <span className="text-[11px] text-emerald-400 font-medium flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Result securely recorded</span>
                </span>
              )}
            </div>
          </div>

          {/* STAGE 2: ML COMPETENCY EVALUATION (ADVISORY ONLY) */}
          <div className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-5 sm:p-6 shadow-xl flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider gap-2">
                <span className="text-indigo-400">2. ML Competency</span>
                <span className="text-indigo-300">Advisory Only</span>
              </div>

              <div>
                <span className="text-2xl sm:text-3xl font-bold font-sora text-white block leading-tight">
                  {competencyLabel}
                </span>
                <span className="text-xs text-slate-400 block mt-1">
                  Advisory Output: <strong className="text-white">{decisionLabel}</strong>
                  {hasConfidence && <> &bull; Model Confidence: {confidenceDisplay}</>}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-[#080d1a]/80 border border-[#1b2542] space-y-1.5 text-xs">
                <span className="font-semibold text-slate-300 block text-[11px]">
                  {requiredTopics.length > 0 ? 'Task Assessment Scores:' : 'Recorded Topic Scores:'}
                </span>
                <div className="space-y-1 text-[11px] text-slate-300">
                  {mlTopicRows.map((row) => (
                    <div key={row.key} className="flex items-center justify-between gap-2">
                      <span className="text-slate-400 truncate">{row.label}:</span>
                      <strong className={row.value === 'Not Assessed' ? 'text-slate-500 font-medium' : 'text-white'}>
                        {row.value}
                      </strong>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-[#1b2542]">
              <p className="text-[11px] text-slate-400 leading-snug">
                Advisory ML evaluation only. It does not grant or revoke task eligibility.
              </p>
            </div>
          </div>

          {/* STAGE 3: TASK ELIGIBILITY (AUTHORITATIVE DETERMINISTIC ENGINE) */}
          <div className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-5 sm:p-6 shadow-xl flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider gap-2">
                <span className="text-indigo-400">3. Task Eligibility</span>
                {task_eligibility && (
                  <span className={task_eligibility.can_apply ? 'text-emerald-400' : noPositionsLeft ? 'text-rose-400' : 'text-amber-400'}>
                    {task_eligibility.can_apply ? 'Ready to Apply' : noPositionsLeft ? 'Closed' : 'Action Required'}
                  </span>
                )}
              </div>

              <div>
                <span className="text-xl sm:text-2xl font-bold font-sora text-white leading-tight block">
                  {task_eligibility?.state || (passed && isCompletedAttempt ? 'Prerequisites Pending' : 'Ineligible')}
                </span>
                <span className="text-xs text-slate-400 block mt-0.5">
                  {task_title ? `Task: ${task_title}` : 'General Evaluation'}
                </span>
              </div>

              {task_eligibility ? (
                <div className="p-3 rounded-xl bg-[#080d1a]/80 border border-[#1b2542] space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Required Topics:</span>
                    <span className={`font-semibold ${
                      task_eligibility.all_topics_passed === 'Not Required'
                        ? 'text-slate-400'
                        : task_eligibility.all_topics_passed
                        ? 'text-emerald-400'
                        : 'text-amber-400'
                    }`}>
                      {task_eligibility.all_topics_passed === 'Not Required'
                        ? 'Not Required'
                        : task_eligibility.all_topics_passed
                        ? '✓ Passed'
                        : `${mandatoryPassedCount}/${mandatoryTopics.length || 1} Passed`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Certification:</span>
                    <span className={`font-semibold ${
                      prereqs.certification_met ? 'text-emerald-400' : prereqs.certification_pending ? 'text-amber-400' : 'text-rose-400'
                    }`}>
                      {prereqs.certification_met ? '✓ Verified' : prereqs.certification_pending ? 'Pending Verification' : 'Required'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Experience:</span>
                    <span className={`font-semibold ${
                      prereqs.experience_met ? 'text-emerald-400' : prereqs.experience_pending ? 'text-amber-400' : 'text-amber-400'
                    }`}>
                      {prereqs.experience_met ? '✓ Verified' : prereqs.experience_pending ? 'Unverified / Pending' : 'Required'}
                    </span>
                  </div>
                  {typeof task_eligibility.positions_count === 'number' && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-400">Open Positions:</span>
                      <span className={`font-semibold ${noPositionsLeft ? 'text-rose-400' : 'text-emerald-400'}`}>
                        {task_eligibility.remaining_positions} of {task_eligibility.positions_count} open
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs text-slate-400 leading-relaxed">
                  Authoritative eligibility is determined per task using deterministic rules (topics, verified certifications, verified experience, and open positions).
                </p>
              )}
            </div>

            <div className="pt-2 border-t border-[#1b2542]">
              <span className="text-[11px] text-slate-400 block truncate" title={task_eligibility?.blocking_reason || ''}>
                {task_eligibility?.blocking_reason || (task_eligibility?.can_apply ? 'All deterministic requirements satisfied.' : 'Deterministic rules determine eligibility.')}
              </span>
            </div>
          </div>
        </div>

        {/* =========================================================================
           TASK ASSESSMENT TOPICS PROGRESS (CONFIGURED FOR THIS TASK ONLY)
           ========================================================================= */}
        {task_eligibility && requiredTopics.length > 0 && (
          <div className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-5 sm:p-6 shadow-xl space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h3 className="text-sm font-bold font-sora text-white uppercase tracking-wider">
                Task Assessment Topics Progress ({task_title})
              </h3>
              <span className="text-xs font-semibold text-indigo-300">
                {passedTopicCount} of {requiredTopics.length} Topics Passed
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {requiredTopics.map((rt) => {
                const normStatus = normalizeTopicStatus(rt.status);
                const topicScore = rt.latest_score ?? rt.score;
                const hasTopicScore = topicScore !== null && topicScore !== undefined;
                const thresholdVal = rt.passing_threshold ?? rt.passing_score ?? 70;

                return (
                  <div
                    key={rt.topic_id}
                    className={`p-4 rounded-xl border flex items-center justify-between gap-3 ${
                      normStatus === 'Passed'
                        ? 'bg-emerald-950/20 border-emerald-500/40'
                        : normStatus === 'Failed'
                        ? 'bg-rose-950/15 border-rose-500/30'
                        : 'bg-[#080d1a]/80 border-[#1b2542]'
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-white block truncate">{rt.name || rt.topic_name}</span>
                      <span className="text-[11px] text-slate-400">
                        Passing Threshold: &ge;{thresholdVal}%
                        {rt.is_mandatory === false ? ' • Optional' : ' • Required'}
                      </span>
                    </div>

                    <span className={`text-xs font-bold px-2.5 py-1 rounded-full border shrink-0 ${
                      normStatus === 'Passed'
                        ? 'bg-emerald-950/60 text-emerald-400 border-emerald-500/40'
                        : normStatus === 'Failed'
                        ? 'bg-rose-950/60 text-rose-400 border-rose-500/40'
                        : normStatus === 'Not Required'
                        ? 'bg-slate-900/70 text-slate-400 border-slate-700/50'
                        : 'bg-amber-950/60 text-amber-300 border-amber-500/40'
                    }`}>
                      {normStatus === 'Passed'
                        ? `✓ Passed${hasTopicScore ? ` (${topicScore}%)` : ''}`
                        : normStatus === 'Failed'
                        ? `✗ Failed${hasTopicScore ? ` (${topicScore}%)` : ''}`
                        : normStatus}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Application Status Alerts */}
        {applicationSuccess && (
          <div className="p-4 rounded-2xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 text-xs sm:text-sm flex items-center gap-3 shadow-lg">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <span>{applicationSuccess}</span>
          </div>
        )}

        {applicationError && (
          <div className="p-4 rounded-2xl bg-rose-950/60 border border-rose-500/40 text-rose-300 text-xs sm:text-sm flex items-center gap-3 shadow-lg">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{applicationError}</span>
          </div>
        )}

        {/* =========================================================================
           PRIMARY CALL-TO-ACTION CONTAINER
           ========================================================================= */}
        <div className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-5 sm:p-6 shadow-xl flex flex-col sm:flex-row items-center justify-between gap-4">
          <div>
            <span className="text-xs font-bold text-indigo-400 uppercase tracking-wider block">Recommended Next Step</span>
            <p className="text-xs sm:text-sm font-semibold text-white mt-0.5">
              {noPositionsLeft ? (
                'This task has no remaining open positions. Explore other active tasks on your dashboard.'
              ) : task_eligibility?.next_topic_needed ? (
                <span>Complete the remaining required assessment: <strong className="text-indigo-300">{task_eligibility.next_topic_needed.name}</strong></span>
              ) : task_eligibility?.can_apply ? (
                'All task requirements satisfied. You may submit your application.'
              ) : !isCompletedAttempt || !passed ? (
                'Retake the assessment when ready to meet the required passing threshold.'
              ) : (
                'Review your profile prerequisites or explore matching task opportunities.'
              )}
            </p>
          </div>

          <div className="flex items-center gap-3 w-full sm:w-auto justify-end shrink-0">
            <button
              type="button"
              onClick={() => navigate('/dashboard')}
              className="px-4 py-2 rounded-xl border border-[#1e2a4a] bg-[#151f38]/60 hover:bg-[#151f38] text-slate-300 hover:text-white font-semibold text-xs transition-all cursor-pointer"
            >
              Dashboard
            </button>

            {!noPositionsLeft && task_eligibility?.next_topic_needed ? (
              <button
                type="button"
                onClick={() => navigate(`/agent/assessment/${task_id}?topicId=${task_eligibility.next_topic_needed.topic_id}`)}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-semibold text-xs shadow-lg shadow-indigo-600/25 transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <span>Continue: {task_eligibility.next_topic_needed.name}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : !noPositionsLeft && task_eligibility?.can_apply ? (
              <button
                type="button"
                onClick={() => handleApply(task_id)}
                disabled={isApplying}
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 text-white font-semibold text-xs shadow-lg shadow-emerald-600/30 transition-all flex items-center gap-1.5 cursor-pointer"
              >
                {isApplying ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Submitting...</span>
                  </>
                ) : (
                  <>
                    <Briefcase className="w-3.5 h-3.5" />
                    <span>Submit Application</span>
                  </>
                )}
              </button>
            ) : !isCompletedAttempt || !passed ? (
              <button
                type="button"
                onClick={() => navigate(`/agent/assessment/${task_id || 'general'}?topicId=${topic_id}`)}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-500 hover:to-amber-600 text-white font-semibold text-xs shadow-md shadow-amber-600/20 transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retake Assessment</span>
              </button>
            ) : null}
          </div>
        </div>
      </main>
    </div>
  );
};
export default AssessmentResultsPage;
