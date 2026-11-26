import React, { useEffect, useState } from 'react';
import {
  Award,
  Briefcase,
  CheckCircle2,
  ExternalLink,
  FileText,
  ShieldCheck,
  Star,
  X,
} from 'lucide-react';

const formatShortDate = (isoString) => {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return String(isoString).slice(0, 10);
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
};

const formatMonthYear = (isoString) => {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
};

const STATUS_BADGE = {
  VERIFIED: 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40',
  ACTIVE: 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40',
  PENDING: 'bg-amber-950/70 text-amber-300 border-amber-500/40',
  REJECTED: 'bg-rose-950/70 text-rose-300 border-rose-500/40',
  EXPIRED: 'bg-rose-950/70 text-rose-300 border-rose-500/40',
};

export const AgentDossierModal = ({
  isOpen,
  agent,
  profile,
  isLoading,
  onClose,
  onOpenTaskApplicants,
}) => {
  const [activeTab, setActiveTab] = useState('overview');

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

  if (!isOpen || !agent) return null;

  const initials = agent.full_name
    ? agent.full_name
        .split(' ')
        .filter(Boolean)
        .map((n) => n[0])
        .join('')
        .substring(0, 2)
        .toUpperCase()
    : 'AG';

  const experiences = Array.isArray(profile?.experiences) ? profile.experiences : [];
  const certifications = Array.isArray(profile?.certifications) ? profile.certifications : [];
  const topicAssessments = Array.isArray(profile?.topic_assessments)
    ? profile.topic_assessments
    : [];
  const pastTasks = Array.isArray(profile?.past_tasks) ? profile.past_tasks : [];
  const activeAssignments = Array.isArray(profile?.active_assignments)
    ? profile.active_assignments
    : [];

  const totalVerifiedMonths =
    profile?.verified_experience?.total_months ??
    profile?.verified_experience?.total_verified_months ??
    agent.experience_months ??
    0;

  const passedTopicCount = topicAssessments.filter((t) => t.passed).length;
  const pastCount = profile?.past_tasks_count ?? agent.past_tasks_count ?? 0;
  const avgRating = profile?.average_rating ?? agent.average_rating ?? null;
  const readinessScore = profile?.readiness_score;
  const readinessChecks = profile?.readiness_checks;

  const tabs = [
    { id: 'overview', label: 'Overview' },
    { id: 'experience', label: 'Experience', count: experiences.length },
    { id: 'certifications', label: 'Certifications', count: certifications.length },
    { id: 'topics', label: 'Topic Assessments', count: topicAssessments.length },
    { id: 'past_tasks', label: 'Past Tasks', count: pastCount + activeAssignments.length },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] bg-[#0b1020] rounded-2xl shadow-2xl border border-[#202e52] flex flex-col overflow-hidden text-[#e8ebf7]"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-5 sm:p-6 border-b border-[#1b2542] flex items-center justify-between bg-[#0d1428]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 text-white font-bold text-sm flex items-center justify-center shrink-0 shadow-md">
              {initials}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold font-sora text-white truncate">
                  {profile?.full_name || agent.full_name}
                </h3>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                    (profile?.agent_status || agent.status) === 'ACTIVE'
                      ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40'
                      : 'bg-slate-900/70 text-slate-400 border-slate-700/50'
                  }`}
                >
                  {profile?.agent_status || agent.status || 'ACTIVE'}
                </span>
              </div>
              <p className="text-xs text-slate-400 truncate mt-0.5">
                {profile?.email || agent.email} &bull; Agent ID: #{agent.agent_id}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-2 rounded-xl hover:bg-[#151f38] transition-colors cursor-pointer shrink-0"
            aria-label="Close agent profile"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-6 pt-2 border-b border-[#1b2542] flex items-center gap-2 bg-[#0d1428]/60 text-xs overflow-x-auto shrink-0">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`pb-2.5 pt-1.5 px-3 font-semibold transition-all cursor-pointer border-b-2 flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === tab.id
                  ? 'border-indigo-500 text-indigo-400'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#15203d] text-slate-300 border border-[#2b3a67]">
                  {tab.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 text-xs text-slate-300 flex-1">
          {isLoading ? (
            <div className="py-12 text-center">
              <div className="w-7 h-7 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin mx-auto mb-2.5" />
              <p className="text-xs text-slate-400">
                Loading agent dossier and credential records...
              </p>
            </div>
          ) : (
            <>
              {/* OVERVIEW TAB */}
              {activeTab === 'overview' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded-xl bg-[#0d1428] border border-[#1b2542]">
                      <span className="text-[10px] text-slate-400 block uppercase font-bold">
                        Current Workload
                      </span>
                      <span className="font-semibold text-white mt-0.5 block">
                        {activeAssignments.length > 0
                          ? `${activeAssignments.length} active task${activeAssignments.length === 1 ? '' : 's'}`
                          : 'Available'}
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-[#0d1428] border border-[#1b2542]">
                      <span className="text-[10px] text-slate-400 block uppercase font-bold">
                        Verified Tenure
                      </span>
                      <span className="font-semibold text-white mt-0.5 block">
                        {totalVerifiedMonths} months
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-[#0d1428] border border-[#1b2542]">
                      <span className="text-[10px] text-slate-400 block uppercase font-bold">
                        Topics Passed
                      </span>
                      <span className="font-semibold text-white mt-0.5 block">
                        {passedTopicCount} of {topicAssessments.length}
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-[#0d1428] border border-[#1b2542]">
                      <span className="text-[10px] text-slate-400 block uppercase font-bold">
                        Past Tasks
                      </span>
                      <span className="font-semibold text-white mt-0.5 block">
                        {pastCount > 0 ? (
                          <span className="inline-flex items-center gap-1">
                            <span>{pastCount}</span>
                            {avgRating != null && (
                              <>
                                <span>&middot;</span>
                                <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                                <span>{Number(avgRating).toFixed(1)}</span>
                              </>
                            )}
                          </span>
                        ) : (
                          'None yet'
                        )}
                      </span>
                    </div>
                  </div>

                  {/* Contact & Location */}
                  <div className="p-4 rounded-xl bg-[#0d1428] border border-[#1b2542] space-y-3">
                    <h4 className="text-xs font-bold font-sora text-white uppercase tracking-wider">
                      Contact Information
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <span className="text-[10px] text-slate-400 block font-semibold">
                          Email Address
                        </span>
                        <span className="text-xs text-white break-all">
                          {profile?.email || agent.email}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 block font-semibold">
                          Phone Number
                        </span>
                        <span className="text-xs text-white">
                          {profile?.phone || agent.phone || 'None recorded'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 block font-semibold">
                          Location
                        </span>
                        <span className="text-xs text-white">
                          {profile?.location || agent.location || 'Not specified'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Background & Declared Skills */}
                  <div className="p-4 rounded-xl bg-[#0d1428] border border-[#1b2542] space-y-3">
                    <div>
                      <h4 className="text-xs font-bold font-sora text-white uppercase tracking-wider mb-1.5">
                        Professional Background
                      </h4>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        {profile?.bio || profile?.education || agent.education || 'No detailed background provided.'}
                      </p>
                    </div>

                    {(profile?.declared_skills?.length > 0 || profile?.specialisations?.length > 0) && (
                      <div className="pt-3 border-t border-[#1b2542] flex flex-wrap gap-1.5">
                        {(profile.specialisations || []).map((cat) => (
                          <span
                            key={`cat-${cat.category_id || cat.category_name}`}
                            className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-950/70 text-indigo-300 border border-indigo-500/35"
                          >
                            {cat.category_name || cat}
                          </span>
                        ))}
                        {(profile.declared_skills || []).map((sk) => (
                          <span
                            key={`sk-${sk.skill_id || sk.skill_name}`}
                            className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#121a33] text-slate-300 border border-[#24335c]"
                          >
                            {sk.skill_name || sk}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Profile Readiness */}
                  {readinessScore !== undefined && (
                    <div className="p-4 rounded-xl bg-indigo-950/30 border border-indigo-500/30">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-bold text-indigo-300">
                          Profile Readiness
                        </span>
                        <span className="text-xs font-bold text-white">
                          {readinessScore}% Complete
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-[#12192e] overflow-hidden">
                        <div
                          className="bg-indigo-500 h-full transition-all duration-300"
                          style={{ width: `${Math.min(100, readinessScore || 0)}%` }}
                        />
                      </div>
                      {readinessChecks && (
                        <div className="grid grid-cols-3 gap-2 mt-3 text-[11px]">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                readinessChecks.personal_info ? 'bg-emerald-400' : 'bg-slate-600'
                              }`}
                            />
                            <span className="text-slate-400">Personal Info</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                readinessChecks.experience ? 'bg-emerald-400' : 'bg-slate-600'
                              }`}
                            />
                            <span className="text-slate-400">Experience</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                readinessChecks.certification ? 'bg-emerald-400' : 'bg-slate-600'
                              }`}
                            />
                            <span className="text-slate-400">Certifications</span>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* EXPERIENCE TAB */}
              {activeTab === 'experience' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between pb-1">
                    <span className="text-xs font-bold text-white uppercase tracking-wider">
                      Work Experience Records ({experiences.length})
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Total Verified: <strong className="text-white">{totalVerifiedMonths} months</strong>
                    </span>
                  </div>

                  {experiences.length > 0 ? (
                    <div className="space-y-3">
                      {experiences.map((exp, idx) => (
                        <div
                          key={exp.experience_id || idx}
                          className="p-4 rounded-xl bg-[#0d1428] border border-[#1b2542] space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h4 className="text-sm font-bold text-white">{exp.job_title}</h4>
                              <p className="text-xs text-indigo-400 font-medium">
                                {exp.company} &bull; {exp.work_category}
                              </p>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                STATUS_BADGE[exp.verification_status] ||
                                'bg-slate-900 text-slate-300 border-slate-700'
                              }`}
                            >
                              {exp.verification_status}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400">
                            {formatShortDate(exp.start_date)} &rarr;{' '}
                            {exp.is_current ? 'Present' : formatShortDate(exp.end_date)}
                          </p>
                          {exp.description && (
                            <p className="text-xs text-slate-300 leading-relaxed pt-1">
                              {exp.description}
                            </p>
                          )}
                          {exp.supervisor_name && (
                            <div className="pt-2 border-t border-[#1b2542] text-[11px] text-slate-400 flex flex-wrap items-center gap-3">
                              <span>
                                Supervisor: <strong className="text-slate-300">{exp.supervisor_name}</strong>
                              </span>
                              {exp.supervisor_email && <span>({exp.supervisor_email})</span>}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="py-10 text-center bg-[#0d1428] rounded-xl border border-[#1b2542]">
                      <Briefcase className="w-8 h-8 text-slate-600 mx-auto mb-2" />
                      <p className="text-xs font-semibold text-slate-300">
                        No work experience records logged
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Candidate has not yet submitted employment tenure entries.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* CERTIFICATIONS TAB */}
              {activeTab === 'certifications' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between pb-1">
                    <span className="text-xs font-bold text-white uppercase tracking-wider">
                      Certifications ({certifications.length})
                    </span>
                  </div>

                  {certifications.length > 0 ? (
                    <div className="space-y-3">
                      {certifications.map((cert, idx) => (
                        <div
                          key={cert.agent_certification_id || idx}
                          className="p-4 rounded-xl bg-[#0d1428] border border-[#1b2542] space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h4 className="text-sm font-bold text-white">
                                {cert.certification_name || 'Certification'}
                              </h4>
                              <p className="text-xs text-indigo-400 font-medium">
                                {cert.issuing_organization || 'Issuing Authority'}
                              </p>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                STATUS_BADGE[cert.effective_status || cert.status] ||
                                'bg-amber-950/70 text-amber-300 border-amber-500/40'
                              }`}
                            >
                              {cert.effective_status || cert.status}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400 grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <span>
                              Certificate #:{' '}
                              <strong className="text-slate-300">
                                {cert.certificate_number || '—'}
                              </strong>
                            </span>
                            <span>Issued: {formatShortDate(cert.issue_date)}</span>
                          </div>
                          {(cert.credential_url || cert.document_original_name) && (
                            <div className="pt-2 border-t border-[#1b2542] flex flex-wrap items-center gap-4">
                              {cert.credential_url && (
                                <a
                                  href={cert.credential_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-indigo-400 hover:text-indigo-300 text-xs inline-flex items-center gap-1"
                                >
                                  <span>Credential URL</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                              {cert.document_original_name && (
                                <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                                  <FileText className="w-3 h-3 text-slate-500" />
                                  <span>{cert.document_original_name}</span>
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="py-10 text-center bg-[#0d1428] rounded-xl border border-[#1b2542]">
                      <Award className="w-8 h-8 text-slate-600 mx-auto mb-2" />
                      <p className="text-xs font-semibold text-slate-300">
                        No certifications recorded
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Candidate has not yet submitted verified certifications.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* TOPIC ASSESSMENTS TAB */}
              {activeTab === 'topics' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between pb-1">
                    <span className="text-xs font-bold text-white uppercase tracking-wider">
                      Topic Assessment Results ({topicAssessments.length})
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {passedTopicCount} passed
                    </span>
                  </div>

                  {topicAssessments.length > 0 ? (
                    <div className="space-y-2.5">
                      {topicAssessments.map((topic) => (
                        <div
                          key={topic.topic_id}
                          className="p-4 rounded-xl bg-[#0d1428] border border-[#1b2542] flex items-center justify-between gap-4"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-white truncate">
                              {topic.topic_name}
                            </p>
                            <p className="text-[11px] text-slate-400 mt-0.5">
                              Passing threshold: {Math.round(topic.passing_score || 70)}% &bull; Completed{' '}
                              {formatShortDate(topic.completed_at)}
                            </p>
                          </div>
                          <div className="flex items-center gap-2.5 shrink-0">
                            <span className="text-sm font-bold text-white">
                              {topic.score !== null && topic.score !== undefined
                                ? `${Math.round(topic.score)}%`
                                : '—'}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                topic.passed
                                  ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40'
                                  : 'bg-rose-950/70 text-rose-300 border-rose-500/40'
                              }`}
                            >
                              {topic.passed ? 'Passed' : 'Failed'}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="py-10 text-center bg-[#0d1428] rounded-xl border border-[#1b2542]">
                      <ShieldCheck className="w-8 h-8 text-slate-600 mx-auto mb-2" />
                      <p className="text-xs font-semibold text-slate-300">
                        No topic assessments completed yet
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Scores appear here once the agent completes task-required topic exams.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* PAST TASKS & ACTIVE WORKLOAD TAB */}
              {activeTab === 'past_tasks' && (
                <div className="space-y-5">
                  {activeAssignments.length > 0 && (
                    <div className="space-y-2.5">
                      <h4 className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                        Currently Active Assignments ({activeAssignments.length})
                      </h4>
                      {activeAssignments.map((asg) => (
                        <div
                          key={asg.assignment_id}
                          className="p-3.5 rounded-xl bg-emerald-950/20 border border-emerald-500/35 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">
                              {asg.task_name}
                            </p>
                            <p className="text-[11px] text-slate-400 mt-0.5">
                              {asg.assignment_reference} &bull; Assigned {formatShortDate(asg.assigned_at)}
                            </p>
                          </div>
                          {onOpenTaskApplicants && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenTaskApplicants(asg.task_id);
                              }}
                              className="px-3 py-1.5 rounded-xl bg-[#0d1428] hover:bg-[#15203d] text-emerald-300 border border-emerald-500/35 text-[11px] font-semibold cursor-pointer shrink-0"
                            >
                              Open Task
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h4 className="text-[11px] font-bold uppercase tracking-wider text-indigo-400">
                        Completed Past Tasks ({pastTasks.length})
                      </h4>
                      {avgRating != null && (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-300">
                          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                          <span>{Number(avgRating).toFixed(1)} AVG</span>
                        </span>
                      )}
                    </div>

                    {pastTasks.length > 0 ? (
                      <div className="space-y-2.5">
                        {pastTasks.map((pt) => (
                          <div
                            key={pt.assignment_id}
                            className="p-4 rounded-xl bg-[#0d1428] border border-[#1b2542] space-y-1.5"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <p className="text-sm font-bold text-white">{pt.task_name}</p>
                                <p className="text-[11px] text-slate-400">
                                  {pt.category_name || 'Operations'} &bull; Completed{' '}
                                  {formatMonthYear(pt.completed_at) || formatShortDate(pt.completed_at)}
                                </p>
                              </div>
                              {pt.performance_rating != null && (
                                <span className="inline-flex items-center gap-1 font-bold text-white text-xs shrink-0">
                                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                                  <span>{Number(pt.performance_rating).toFixed(1)}</span>
                                </span>
                              )}
                            </div>
                            {pt.completion_notes && (
                              <p className="text-xs text-slate-300 leading-relaxed">
                                &ldquo;{pt.completion_notes}&rdquo;
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="py-10 text-center bg-[#0d1428] rounded-xl border border-[#1b2542]">
                        <CheckCircle2 className="w-8 h-8 text-slate-600 mx-auto mb-2" />
                        <p className="text-xs font-semibold text-slate-300">
                          No completed VerifyMesh tasks yet
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Completed assignments and Workforce Officer ratings will appear here.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-[#1b2542] flex items-center justify-between bg-[#0d1428] shrink-0">
          <span className="text-xs text-slate-500">
            VerifyMesh Talent Dossier &bull; Officer Inspection Mode
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#12192e] text-slate-300 hover:text-white hover:bg-[#1a2542] border border-[#2b3a67] transition-all cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
