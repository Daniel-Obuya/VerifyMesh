import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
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
            className="w-full py-2.5 bg-gradient-to-r from-[#2942d9] to-[#5a6ef0] hover:brightness-110 text-white text-xs font-semibold rounded-xl shadow-lg shadow-indigo-600/20 transition-all cursor-pointer"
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
    task_eligibility = null
  } = attemptData;

  const isCompletedAttempt = attemptStatus === 'SUBMITTED' || attemptStatus === 'COMPLETED' || score !== null;
  const hasScore = score !== null && score !== undefined;
  const numericScore = hasScore ? Number(score) : 0;
  const numericPassMark = Number(passing_score ?? 70);
  const scoreDisplay = hasScore
    ? `${Number.isInteger(numericScore) ? numericScore : numericScore.toFixed(1)}%`
    : '—';
  const passMarkDisplay = Number.isInteger(numericPassMark) ? numericPassMark : numericPassMark.toFixed(1);
  const clampedScore = Math.min(100, Math.max(0, numericScore));
  const clampedPassMark = Math.min(100, Math.max(0, numericPassMark));

  const requiredTopics = task_eligibility?.required_topics || [];
  const prereqs = task_eligibility?.prerequisites || {};
  const isAttemptLimitReached = task_eligibility?.state === 'Attempt Limit Reached';
  const noPositionsLeft =
    task_eligibility &&
    ((typeof task_eligibility.remaining_positions === 'number' && task_eligibility.remaining_positions <= 0) ||
      (task_eligibility.task_status && task_eligibility.task_status !== 'ACTIVE'));

  const normalizeTopicStatus = (rawStatus) => {
    if (rawStatus === 'Passed' || rawStatus === 'Failed' || rawStatus === 'Not Required') return rawStatus;
    if (rawStatus === 'Needed' || !rawStatus) return 'Not Started';
    return rawStatus;
  };

  // Outcome Card copy & theme
  const outcomeState = !isCompletedAttempt ? 'incomplete' : passed ? 'passed' : 'failed';
  const outcomeTitle =
    outcomeState === 'passed'
      ? `You passed ${topic_name}`
      : outcomeState === 'failed'
      ? `You didn't pass ${topic_name}`
      : `${topic_name} wasn't completed`;

  const outcomeSubtitle =
    outcomeState === 'passed'
      ? `You met the ${passMarkDisplay}% pass mark. Your result is securely recorded.`
      : outcomeState === 'failed'
      ? isAttemptLimitReached
        ? `You need ${passMarkDisplay}% to pass. You have used all available attempts for this topic.`
        : `You need ${passMarkDisplay}% to pass. You can retake it whenever you're ready.`
      : "No score was recorded for this attempt. You can start a new attempt whenever you're ready.";

  // Card 2 footer summary
  const getTaskEligibilityFootnote = () => {
    if (!task_eligibility) return '';
    if (applicationSuccess || task_eligibility.state === 'Application Submitted' || task_eligibility.state === 'Assigned') {
      return 'Your application is on record with the Workforce Officer for this task.';
    }
    if (noPositionsLeft) {
      return 'All positions for this task are currently filled or closed. Explore other open tasks from your dashboard.';
    }
    if (task_eligibility.can_apply) {
      return 'All task requirements are verified. You are ready to submit your application.';
    }
    const certOk = prereqs.certification_met !== false;
    const expOk = prereqs.experience_met !== false;
    if (certOk && expOk && !passed && isCompletedAttempt) {
      return `Your certification and work experience are verified. Pass the assessment with ${passMarkDisplay}% or higher to apply for this task.`;
    }
    if (task_eligibility.blocking_reason) {
      return task_eligibility.blocking_reason;
    }
    return 'Complete any remaining verified requirements above to apply for this task.';
  };

  // Topic rows for Card 2 (use configured required_topics, or fall back to the assessed topic)
  const topicChecklistRows = requiredTopics.length > 0
    ? requiredTopics.map((rt) => ({
        key: rt.topic_id || rt.name || rt.topic_name,
        name: rt.name || rt.topic_name,
        status: normalizeTopicStatus(rt.status),
        score: rt.latest_score ?? rt.score,
        threshold: rt.passing_threshold ?? rt.passing_score ?? numericPassMark,
      }))
    : [
        {
          key: topic_id || 'assessed-topic',
          name: topic_name || 'Assessment',
          status: !isCompletedAttempt ? 'Not Started' : passed ? 'Passed' : 'Failed',
          score: hasScore ? numericScore : null,
          threshold: numericPassMark,
        },
      ];

  const isApplied = Boolean(
    applicationSuccess ||
      ['Application Submitted', 'Under Review', 'Shortlisted', 'Assigned'].includes(task_eligibility?.state)
  );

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
              onClick={() => navigate(`/tasks/${task_id}`)}
              className="text-xs font-semibold text-indigo-400 hover:text-indigo-300 transition-colors hidden sm:flex items-center gap-1 cursor-pointer"
            >
              <span>View Task Details</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}

          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 text-white font-bold text-xs flex items-center justify-center shadow-xs">
            {userInitials}
          </div>
        </div>
      </header>

      {/* Main Centered Report */}
      <main className="flex-1 py-8 sm:py-10 px-4 max-w-2xl w-full mx-auto space-y-5 relative z-10">
        {/* CARD 1: ASSESSMENT OUTCOME & PRIMARY ACTION */}
        <section
          className={`bg-[#0b1020] rounded-2xl p-6 sm:p-7 shadow-xl border ${
            outcomeState === 'passed'
              ? 'border-emerald-500/35'
              : outcomeState === 'failed'
              ? 'border-amber-500/25'
              : 'border-[#1b2542]'
          }`}
        >
          {/* Status Pill */}
          <span
            className={`inline-flex items-center px-3 py-0.5 rounded-full text-xs font-semibold border ${
              outcomeState === 'passed'
                ? 'bg-emerald-950/60 text-emerald-400 border-emerald-500/40'
                : outcomeState === 'failed'
                ? 'bg-rose-950/60 text-rose-400 border-rose-500/35'
                : 'bg-slate-900/80 text-slate-300 border-slate-700'
            }`}
          >
            {outcomeState === 'passed' ? 'Passed' : outcomeState === 'failed' ? 'Failed' : attemptStatus || 'Incomplete'}
          </span>

          {/* Headline & 1-line subtitle */}
          <h1 className="font-sora text-xl sm:text-2xl font-bold text-white tracking-tight mt-3">
            {outcomeTitle}
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1 leading-relaxed">
            {outcomeSubtitle}
          </p>

          {/* Score + Pass Mark Bar */}
          <div className="mt-6 space-y-2.5">
            <div className="flex items-baseline justify-between gap-4">
              <span
                className={`font-sora text-3xl font-bold tracking-tight ${
                  outcomeState === 'passed'
                    ? 'text-emerald-400'
                    : outcomeState === 'failed'
                    ? 'text-amber-400'
                    : 'text-slate-400'
                }`}
              >
                {scoreDisplay}
              </span>
              <span className="text-xs font-medium text-slate-400">
                Pass mark <strong className="text-indigo-400 font-semibold">{passMarkDisplay}%</strong>
              </span>
            </div>

            <div className="relative h-2 rounded-full bg-[#1a2238] overflow-visible">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  outcomeState === 'passed'
                    ? 'bg-emerald-400'
                    : outcomeState === 'failed'
                    ? 'bg-amber-400'
                    : 'bg-slate-600'
                }`}
                style={{ width: `${clampedScore}%` }}
              />
              <div
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[2px] h-4 bg-indigo-400 rounded-full"
                style={{ left: `${clampedPassMark}%` }}
                title={`Pass mark: ${passMarkDisplay}%`}
              />
            </div>
          </div>

          {/* Primary Action Button + Short Note */}
          <div className="mt-6 space-y-2.5">
            {(!isCompletedAttempt || !passed) ? (
              isAttemptLimitReached ? (
                <>
                  <button
                    type="button"
                    onClick={() => navigate('/dashboard')}
                    className="w-full py-3 rounded-xl bg-gradient-to-r from-[#2942d9] to-[#5a6ef0] hover:brightness-110 text-white font-semibold text-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>Return to Dashboard to Request Retake</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <p className="text-[11px] text-slate-400 text-center">
                    You can submit a retake request from your dashboard for Workforce Officer review.
                  </p>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => navigate(`/agent/assessment/${task_id || 'general'}?topicId=${topic_id}`)}
                    className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm shadow-lg shadow-amber-500/15 transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>{isCompletedAttempt ? `Retake ${topic_name}` : `Start ${topic_name}`}</span>
                  </button>
                  <p className="text-[11px] text-slate-400 text-center">
                    Your previous attempt stays on record.
                  </p>
                </>
              )
            ) : !noPositionsLeft && task_eligibility?.next_topic_needed ? (
              <>
                <button
                  type="button"
                  onClick={() => navigate(`/agent/assessment/${task_id}?topicId=${task_eligibility.next_topic_needed.topic_id}`)}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-[#2942d9] to-[#5a6ef0] hover:brightness-110 text-white font-semibold text-sm shadow-lg shadow-indigo-600/20 transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>Continue to {task_eligibility.next_topic_needed.name}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <p className="text-[11px] text-slate-400 text-center">
                  Pass the remaining required topic to become eligible for this task.
                </p>
              </>
            ) : !noPositionsLeft && task_eligibility?.can_apply && !isApplied ? (
              <>
                <button
                  type="button"
                  onClick={() => handleApply(task_id)}
                  disabled={isApplying}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 hover:brightness-110 disabled:opacity-50 text-white font-semibold text-sm shadow-lg shadow-emerald-600/25 transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isApplying ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Submitting Application...</span>
                    </>
                  ) : (
                    <>
                      <Briefcase className="w-4 h-4" />
                      <span>Submit Application</span>
                    </>
                  )}
                </button>
                <p className="text-[11px] text-slate-400 text-center">
                  All requirements are verified. Your application goes directly to the Workforce Officer.
                </p>
              </>
            ) : task_eligibility && prereqs.certification_met === false && !prereqs.certification_pending ? (
              <>
                <button
                  type="button"
                  onClick={() => navigate('/profile?tab=certifications')}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-[#2942d9] to-[#5a6ef0] hover:brightness-110 text-white font-semibold text-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>Upload Required Certification</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <p className="text-[11px] text-slate-400 text-center">
                  Your assessment is passed. Upload your certification to unlock this task.
                </p>
              </>
            ) : task_eligibility && prereqs.experience_met === false && !prereqs.experience_pending ? (
              <>
                <button
                  type="button"
                  onClick={() => navigate('/profile?tab=experience')}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-[#2942d9] to-[#5a6ef0] hover:brightness-110 text-white font-semibold text-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>Log Work Experience</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <p className="text-[11px] text-slate-400 text-center">
                  Your assessment is passed. Add verified work experience to meet task prerequisites.
                </p>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => navigate('/dashboard')}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-[#2942d9] to-[#5a6ef0] hover:brightness-110 text-white font-semibold text-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>Return to Dashboard</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <p className="text-[11px] text-slate-400 text-center">
                  Your passing result stays recorded on your profile.
                </p>
              </>
            )}
          </div>
        </section>

        {/* Application Submission Alerts */}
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

        {/* CARD 2: TASK ELIGIBILITY CHECKLIST */}
        {task_eligibility && (
          <section className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 sm:p-7 shadow-xl">
            {/* Task Header */}
            <div className="pb-4 border-b border-[#1b2542] flex items-start justify-between gap-3">
              <div>
                <h2 className="font-sora text-base font-bold text-white">
                  {task_eligibility.task_title || task_title}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {typeof task_eligibility.remaining_positions === 'number'
                    ? task_eligibility.remaining_positions > 0
                      ? `${task_eligibility.remaining_positions} position${task_eligibility.remaining_positions === 1 ? '' : 's'} open`
                      : 'No positions remaining'
                    : 'Task requirements'}
                </p>
              </div>

              <span
                className={`px-3 py-0.5 rounded-full text-xs font-semibold border shrink-0 ${
                  isApplied
                    ? 'bg-blue-950/60 text-blue-300 border-blue-500/35'
                    : task_eligibility.can_apply
                    ? 'bg-emerald-950/60 text-emerald-400 border-emerald-500/35'
                    : noPositionsLeft
                    ? 'bg-slate-900/70 text-slate-400 border-slate-700'
                    : 'bg-rose-950/60 text-rose-400 border-rose-500/35'
                }`}
              >
                {isApplied
                  ? 'Applied'
                  : task_eligibility.can_apply
                  ? 'Eligible'
                  : noPositionsLeft
                  ? 'Closed'
                  : 'Not eligible'}
              </span>
            </div>

            {/* Divided Requirements Rows */}
            <div className="divide-y divide-[#1b2542]">
              {/* Certification Row */}
              <div className="py-3.5 flex items-center justify-between gap-3">
                <span className="text-xs sm:text-sm font-semibold text-white">Certification</span>
                <div className="flex items-center gap-2 shrink-0">
                  {prereqs.certification_met ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-950/60 text-emerald-400 border border-emerald-500/35">
                      ✓ Verified
                    </span>
                  ) : prereqs.certification_pending ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-950/60 text-amber-300 border border-amber-500/35">
                      Pending review
                    </span>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => navigate('/profile?tab=certifications')}
                        className="text-[11px] font-semibold text-indigo-400 hover:text-indigo-300 cursor-pointer"
                      >
                        Upload &rarr;
                      </button>
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-950/60 text-rose-400 border border-rose-500/35">
                        ✗ Required
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Work Experience Row */}
              <div className="py-3.5 flex items-center justify-between gap-3">
                <span className="text-xs sm:text-sm font-semibold text-white">Work experience</span>
                <div className="flex items-center gap-2 shrink-0">
                  {prereqs.experience_met ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-950/60 text-emerald-400 border border-emerald-500/35">
                      ✓ Verified
                    </span>
                  ) : prereqs.experience_pending ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-950/60 text-amber-300 border border-amber-500/35">
                      Pending review
                    </span>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => navigate('/profile?tab=experience')}
                        className="text-[11px] font-semibold text-indigo-400 hover:text-indigo-300 cursor-pointer"
                      >
                        Add &rarr;
                      </button>
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-950/60 text-rose-400 border border-rose-500/35">
                        ✗ Required
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Assessment Topic Rows */}
              {topicChecklistRows.map((row) => {
                const rowScore = row.score !== null && row.score !== undefined
                  ? `${Number.isInteger(Number(row.score)) ? Number(row.score) : Number(row.score).toFixed(1)}%`
                  : null;
                const rowThresh = Number.isInteger(Number(row.threshold)) ? Number(row.threshold) : Number(row.threshold).toFixed(1);

                return (
                  <div key={row.key} className="py-3.5 flex items-center justify-between gap-3">
                    <span className="text-xs sm:text-sm font-semibold text-white">{row.name}</span>
                    {row.status === 'Passed' ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-950/60 text-emerald-400 border border-emerald-500/35 shrink-0">
                        ✓ Passed{rowScore ? ` – ${rowScore}` : ''}
                      </span>
                    ) : row.status === 'Failed' ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-950/60 text-rose-400 border border-rose-500/35 shrink-0">
                        ✗ Failed{rowScore ? ` – ${rowScore}` : ''}
                      </span>
                    ) : row.status === 'Not Required' ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-900/70 text-slate-400 border border-slate-700 shrink-0">
                        Not required
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-950/60 text-amber-300 border border-amber-500/35 shrink-0">
                        Needed (&ge;{rowThresh}%)
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Footer Guidance */}
            <div className="pt-4 border-t border-[#1b2542]">
              <p className="text-xs text-slate-400 leading-relaxed">
                {getTaskEligibilityFootnote()}
              </p>
            </div>
          </section>
        )}
      </main>
    </div>
  );
};
export default AssessmentResultsPage;
