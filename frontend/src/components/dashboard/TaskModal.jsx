import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Briefcase,
  ShieldCheck,
  Clock,
  Lock,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { competencyService } from '../../services/competencyService';
import {
  ApplicationStateBadge,
  StatusPill,
} from '../tasks/TaskStatusBadges';
import { formatDateDisplay } from '../../utils/taskStatusUtils';

export const TaskModal = ({
  isOpen,
  onClose,
  task,
  onOpenAssessment,
  onOpenFullDetails,
  onApplySuccess,
  onNavigateProfile,
}) => {
  const dialogRef = useRef(null);
  const pressedOutsideRef = useRef(false);
  const [isApplying, setIsApplying] = useState(false);
  const [applyError, setApplyError] = useState(null);
  const [appliedStatus, setAppliedStatus] = useState(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && task) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen, task]);

  const handleClose = () => {
    setApplyError(null);
    setAppliedStatus(null);
    if (onClose) onClose();
  };

  // Fallback light-dismiss where browser lacks closedby="any"
  const isPointerOutside = (e, dialog) => {
    const rect = dialog.getBoundingClientRect();
    return (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    );
  };

  if (!task) {
    return (
      <dialog
        ref={dialogRef}
        closedby="any"
        aria-label="Task Details"
        onClose={onClose}
        className="hidden"
      />
    );
  }

  const taskId = task.task_id || task.id;
  const currentAppStatus = appliedStatus || task.application_status || 'Not Applied';
  const hasApplied = currentAppStatus !== 'Not Applied' && currentAppStatus !== 'Withdrawn';
  const isAssigned = currentAppStatus === 'Assigned' || task.state === 'Assigned';
  const canApply = Boolean(task.can_apply && !hasApplied);

  const handleApply = async () => {
    setIsApplying(true);
    setApplyError(null);
    try {
      const res = await competencyService.applyForTask(taskId);
      if (res?.success) {
        setAppliedStatus('Application Submitted');
        if (onApplySuccess) onApplySuccess(taskId, 'Application Submitted');
      } else {
        setApplyError(res?.error || 'Failed to submit application.');
      }
    } catch (err) {
      setApplyError(err?.data?.error || err?.message || 'Error communicating with server.');
    } finally {
      setIsApplying(false);
    }
  };

  const prereqs = task.prerequisites || {};
  const examPassingScore = task.exam_passing_score ?? 70;
  const examStatus =
    task.exam_status || (prereqs.assessment_met ? 'Passed' : 'Not Started');
  const isAssessmentPassed = examStatus === 'Passed' || Boolean(prereqs.assessment_met);

  const mandatorySkills =
    task.skills_specification?.mandatory?.length > 0
      ? task.skills_specification.mandatory
      : task.required_skills
        ? String(task.required_skills)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
        : [];
  const preferredSkills = task.skills_specification?.preferred || [];

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      aria-labelledby="task-modal-heading"
      onCancel={(e) => {
        e.preventDefault();
        handleClose();
      }}
      onClose={() => {
        handleClose();
      }}
      onPointerDown={(e) => {
        if (dialogRef.current && !('closedBy' in HTMLDialogElement.prototype)) {
          pressedOutsideRef.current = isPointerOutside(e, dialogRef.current);
        }
      }}
      onPointerUp={(e) => {
        if (
          dialogRef.current &&
          !('closedBy' in HTMLDialogElement.prototype) &&
          pressedOutsideRef.current &&
          isPointerOutside(e, dialogRef.current)
        ) {
          pressedOutsideRef.current = false;
          handleClose();
        }
      }}
      className="m-auto w-[calc(100%-1.5rem)] max-w-2xl bg-[#0d1428] rounded-2xl shadow-2xl border border-[#2b3a67] p-0 text-white max-h-[92vh] overflow-hidden backdrop:bg-black/80 backdrop:backdrop-blur-sm open:flex open:flex-col"
    >
      {/* Header */}
      <div className="p-4 sm:px-6 sm:py-4 border-b border-[#1b2542] flex items-center justify-between bg-[#080d1a] shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${task.can_apply
              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
              : 'bg-indigo-500/15 border-indigo-500/30 text-indigo-400'
              }`}
          >
            <Briefcase className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1
              id="task-modal-heading"
              className="text-base font-bold font-sora text-white leading-snug truncate"
            >
              {task.title || task.task_name}
            </h1>
            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              <ApplicationStateBadge
                state={task.state}
                applicationStatus={currentAppStatus}
                canApply={task.can_apply}
              />
              {task.category && (
                <span className="text-xs text-indigo-400/90 font-medium">
                  &bull; {task.category}
                </span>
              )}
              {task.employer_name && (
                <span className="text-xs text-slate-300 font-medium">
                  &bull; {task.employer_name}
                </span>
              )}
              {task.work_arrangement && (
                <span className="text-xs text-slate-400 font-medium">
                  &bull; {task.work_arrangement}
                  {task.location ? ` (${task.location})` : ''}
                </span>
              )}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={handleClose}
          className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-[#151f38] transition-colors cursor-pointer shrink-0"
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="p-5 sm:p-6 overflow-y-auto space-y-4 text-slate-300 text-xs sm:text-[13px]">
        {task.role_purpose && (
          <div className="p-3 rounded-xl bg-indigo-950/25 border border-indigo-500/30 text-xs space-y-1">
            <span className="font-bold text-indigo-300 uppercase tracking-wide block">
              Role Purpose
            </span>
            <p className="text-slate-200 leading-relaxed">{task.role_purpose}</p>
          </div>
        )}

        <div>
          <h2 className="text-xs font-bold text-indigo-400 uppercase tracking-wider">
            Opportunity Overview
          </h2>
          <p className="text-slate-300 mt-1.5 leading-relaxed whitespace-pre-line">
            {task.description}
          </p>
        </div>

        {Array.isArray(task.responsibilities) && task.responsibilities.length > 0 && (
          <div className="p-3.5 bg-[#0e162d] border border-[#232f52] rounded-xl text-xs space-y-1.5">
            <span className="font-bold text-cyan-300 uppercase tracking-wide block">
              Key Responsibilities
            </span>
            <ul className="list-disc pl-4 space-y-1 text-slate-300">
              {task.responsibilities.map((r, idx) => (
                <li key={idx}>{r}</li>
              ))}
            </ul>
          </div>
        )}

        {Array.isArray(task.deliverables_structured) && task.deliverables_structured.length > 0 ? (
          <div className="p-3.5 bg-[#0e162d] border border-[#232f52] rounded-xl text-xs space-y-1.5">
            <span className="font-bold text-emerald-300 uppercase tracking-wide block">
              Expected Deliverables
            </span>
            <ul className="space-y-1.5 text-slate-300">
              {task.deliverables_structured.map((d, idx) => {
                const target = [d.target_quantity, d.measurement_unit, d.reporting_period]
                  .filter((x) => x !== null && x !== undefined && x !== '')
                  .join(' ');
                return (
                  <li key={idx} className="flex items-start justify-between gap-2">
                    <span>&bull; {d.description}</span>
                    {target && (
                      <span className="px-2 py-0.5 rounded bg-emerald-950/60 text-emerald-300 border border-emerald-500/30 text-[10px] font-semibold shrink-0">
                        {target}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          task.deliverables && (
            <div className="p-3.5 bg-[#0e162d] border border-[#232f52] rounded-xl text-xs space-y-1">
              <span className="font-bold text-indigo-300 uppercase tracking-wide block">
                Deliverables &amp; Scope
              </span>
              <p className="text-slate-300 leading-relaxed whitespace-pre-line">
                {task.deliverables}
              </p>
            </div>
          )
        )}

        {(mandatorySkills.length > 0 || preferredSkills.length > 0) && (
          <div className="space-y-2">
            {mandatorySkills.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-bold uppercase text-indigo-300 mr-1">
                  Required Skills:
                </span>
                {mandatorySkills.map((s) => (
                  <span
                    key={s}
                    className="px-2 py-0.5 rounded-lg bg-indigo-950/50 text-indigo-200 border border-indigo-500/35 text-[11px]"
                  >
                    {s}
                  </span>
                ))}
              </div>
            )}
            {preferredSkills.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-bold uppercase text-slate-400 mr-1">
                  Preferred:
                </span>
                {preferredSkills.map((s) => (
                  <span
                    key={s}
                    className="px-2 py-0.5 rounded-lg bg-[#12192e] text-slate-300 border border-[#23315c] text-[11px]"
                  >
                    {s}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {Array.isArray(task.tools_and_resources) && task.tools_and_resources.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold uppercase text-amber-300 mr-1 inline-flex items-center gap-1">
              <Wrench className="w-3 h-3" aria-hidden="true" /> Tools:
            </span>
            {task.tools_and_resources.map((tool) => (
              <span
                key={tool}
                className="px-2 py-0.5 rounded-lg bg-amber-950/35 text-amber-200 border border-amber-500/35 text-[11px]"
              >
                {tool}
              </span>
            ))}
          </div>
        )}

        {/* Key Terms Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
          <div className="p-3 bg-[#0e162d] border border-[#232f52] rounded-xl">
            <span className="text-slate-400 font-medium block">Compensation</span>
            <span className="font-bold text-white text-sm mt-0.5 block">
              {task.payout || 'Compensation TBD'}
            </span>
          </div>
          <div className="p-3 bg-[#0e162d] border border-[#232f52] rounded-xl">
            <span className="text-slate-400 font-medium block">Positions Open</span>
            <span className="font-bold text-white text-sm mt-0.5 block">
              {task.remaining_positions ?? task.positions_count ?? 1} of{' '}
              {task.positions_count || 1}
            </span>
          </div>
          {(task.expected_duration || task.application_deadline) && (
            <div className="p-3 bg-[#0e162d] border border-[#232f52] rounded-xl col-span-2 sm:col-span-1">
              <span className="text-slate-400 font-medium block">
                {task.expected_duration ? 'Duration' : 'Deadline'}
              </span>
              <span className="font-bold text-white text-sm mt-0.5 block">
                {task.expected_duration || formatDateDisplay(task.application_deadline)}
              </span>
            </div>
          )}
        </div>

        {/* Prerequisites */}
        <div className="space-y-3 pt-1">
          <h2 className="text-xs font-bold text-indigo-400 uppercase tracking-wider">
            Prerequisites &amp; Qualification Requirements
          </h2>

          <div
            className={`p-4 rounded-xl border transition-all ${isAssessmentPassed
              ? 'bg-emerald-950/20 border-emerald-500/30'
              : 'bg-[#0e162d] border-[#232f52]'
              }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-3">
                <div
                  className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 border ${isAssessmentPassed
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                    : 'bg-indigo-500/15 border-indigo-500/30 text-indigo-400'
                    }`}
                >
                  {isAssessmentPassed ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-400 block">
                    Assessment Topics
                  </span>
                  <p className="text-sm font-bold text-white mt-0.5">
                    {!task.exam_required
                      ? 'No Assessment Required'
                      : task.topics_total
                        ? `${task.topics_passed_count || 0} of ${task.topics_total} topics passed`
                        : `Pass Threshold: ${examPassingScore}%`}
                  </p>
                </div>
              </div>
              <StatusPill
                status={
                  !task.exam_required
                    ? 'Not Required'
                    : prereqs.assessment_status || examStatus
                }
              />
            </div>

            {task.exam_required && task.required_topics?.length > 0 && (
              <div className="mt-3 pt-3 border-t border-[#1e2a4a] space-y-2">
                {task.required_topics.map((rt) => (
                  <div
                    key={rt.topic_id}
                    className="flex items-center justify-between gap-2 text-xs bg-[#12192e] p-2.5 rounded-xl border border-[#232f52]"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-white block truncate">
                        {rt.name || rt.topic_name}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        Pass threshold: {rt.passing_threshold ?? rt.passing_score ?? 70}%
                      </span>
                    </div>
                    <StatusPill
                      status={rt.status}
                      suffix={
                        (rt.status === 'Passed' || rt.status === 'Failed') &&
                          (rt.latest_score ?? rt.score) != null
                          ? `${rt.latest_score ?? rt.score}%`
                          : null
                      }
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left">
            <div className="p-3 rounded-xl bg-[#0e162d] border border-[#232f52] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold text-slate-400 uppercase">
                  Certification
                </span>
                <StatusPill status={prereqs.certification_status || 'Not Required'} />
              </div>
              <p
                className="text-xs font-bold text-white truncate"
                title={task.required_certification}
              >
                {task.required_certification || 'None required'}
              </p>
              {!prereqs.certification_met && onNavigateProfile && (
                <button
                  type="button"
                  onClick={() => onNavigateProfile('certifications')}
                  className="text-[10px] font-semibold text-indigo-300 hover:text-white px-2 py-0.5 rounded bg-indigo-500/20 border border-indigo-500/40 cursor-pointer"
                >
                  Manage Certifications &rarr;
                </button>
              )}
            </div>

            <div className="p-3 rounded-xl bg-[#0e162d] border border-[#232f52] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold text-slate-400 uppercase">
                  Min. Experience
                </span>
                <StatusPill status={prereqs.experience_status || 'Not Required'} />
              </div>
              <p className="text-xs font-bold text-white">
                {task.minimum_experience_months
                  ? `${task.minimum_experience_months} Months`
                  : 'None required'}
              </p>
              {!prereqs.experience_met && onNavigateProfile && (
                <button
                  type="button"
                  onClick={() => onNavigateProfile('experience')}
                  className="text-[10px] font-semibold text-indigo-300 hover:text-white px-2 py-0.5 rounded bg-indigo-500/20 border border-indigo-500/40 cursor-pointer"
                >
                  Log Experience &rarr;
                </button>
              )}
            </div>
          </div>
        </div>

        {applyError && (
          <div className="p-3.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-xs text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{applyError}</span>
          </div>
        )}

        {hasApplied ? (
          <div className="p-3.5 rounded-xl bg-blue-950/40 border border-blue-500/30 flex items-start gap-2.5">
            <Clock className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-bold text-white">Application Recorded</p>
              <p className="text-xs text-slate-300 mt-0.5">
                Current status: <strong className="text-indigo-400">{currentAppStatus}</strong>.
              </p>
            </div>
          </div>
        ) : task.blocking_reason && !canApply ? (
          <div className="p-3.5 rounded-xl bg-amber-950/40 border border-amber-500/30 text-xs text-amber-200/90 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>{task.blocking_reason}</span>
          </div>
        ) : canApply ? (
          <div className="p-3.5 rounded-xl bg-emerald-950/40 border border-emerald-500/30 text-xs text-emerald-300 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>All mandatory requirements are verified. You are ready to apply.</span>
          </div>
        ) : null}
      </div>

      {/* Footer */}
      <div className="p-4 sm:px-6 border-t border-[#1b2542] flex items-center justify-between gap-2 flex-wrap bg-[#080d1a] shrink-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleClose}
            className="px-3.5 py-2 text-xs font-semibold text-slate-400 hover:text-white rounded-xl hover:bg-[#151f38] transition-colors cursor-pointer"
          >
            Close
          </button>
          {onOpenFullDetails && (
            <button
              type="button"
              onClick={() => {
                handleClose();
                onOpenFullDetails(taskId);
              }}
              className="px-3.5 py-2 text-xs font-semibold text-indigo-300 hover:text-white rounded-xl bg-[#12192e] border border-[#23315c] hover:border-indigo-500/50 transition-colors cursor-pointer"
            >
              Open Full Details Page
            </button>
          )}
        </div>

        {isAssigned || hasApplied ? (
          <span className="text-xs font-semibold text-slate-400 py-2">
            Status: <strong className="text-white">{currentAppStatus}</strong>
          </span>
        ) : !isAssessmentPassed && task.exam_required ? (
          <button
            type="button"
            onClick={() => {
              onClose();
              if (onOpenAssessment) onOpenAssessment(task);
            }}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#2942d9] to-[#5a6ef0] hover:brightness-110 text-white font-semibold text-xs shadow-[0_0_15px_rgba(70,93,235,0.4)] flex items-center gap-1.5 cursor-pointer transition-all"
          >
            <span>Complete Assessment</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        ) : canApply ? (
          <button
            type="button"
            onClick={handleApply}
            disabled={isApplying}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 hover:brightness-110 text-white font-semibold text-xs shadow-[0_0_15px_rgba(16,185,129,0.35)] flex items-center gap-1.5 cursor-pointer transition-all"
          >
            <span>{isApplying ? 'Submitting...' : 'Submit Application'}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        ) : (
          <button
            type="button"
            disabled
            className="px-4 py-2 rounded-xl bg-[#12192e] text-slate-500 font-semibold text-xs border border-[#232f52] cursor-not-allowed flex items-center gap-1.5"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Prerequisites Pending</span>
          </button>
        )}
      </div>
    </dialog>
  );
};
