import React from 'react';
import {
  CheckCircle2,
  Clock,
  AlertCircle,
  XCircle,
  Lock,
  Sparkles,
} from 'lucide-react';
import { getQualificationStatusMeta } from '../../utils/taskStatusUtils';

export const StatusPill = ({ status, suffix = null, className = '' }) => {
  const meta = getQualificationStatusMeta(status);
  const Icon = meta.icon;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 ${meta.className} ${className}`}
    >
      <Icon className={`w-3.5 h-3.5 ${meta.iconClassName}`} aria-hidden="true" />
      <span>
        {meta.label}
        {suffix ? ` (${suffix})` : ''}
      </span>
    </span>
  );
};

export const ApplicationStateBadge = ({ state, applicationStatus, canApply }) => {
  const effective =
    applicationStatus && applicationStatus !== 'Not Applied'
      ? applicationStatus
      : state || 'Requirements Pending';

  if (effective === 'Assigned') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-950/60 text-emerald-400 border border-emerald-500/40">
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
        Assigned
      </span>
    );
  }
  if (effective === 'Shortlisted') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-950/60 text-indigo-300 border border-indigo-500/40">
        <Sparkles className="w-3.5 h-3.5 text-indigo-400" aria-hidden="true" />
        Shortlisted
      </span>
    );
  }
  if (effective === 'Application Submitted' || effective === 'Under Review') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-950/60 text-blue-300 border border-blue-500/40">
        <Clock className="w-3.5 h-3.5 text-blue-400" aria-hidden="true" />
        {effective}
      </span>
    );
  }
  if (effective === 'Rejected' || effective === 'Attempt Limit Reached') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-950/60 text-rose-400 border border-rose-500/40">
        <XCircle className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
        {effective}
      </span>
    );
  }
  if (effective === 'Ready to Apply' || canApply) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-950/60 text-emerald-400 border border-emerald-500/40">
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
        Ready to Apply
      </span>
    );
  }
  if (
    effective === 'Assessment Needed' ||
    effective === 'Verification Pending' ||
    effective === 'Certification Required' ||
    String(effective).startsWith('Requires ')
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-950/60 text-amber-300 border border-amber-500/40">
        <AlertCircle className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
        {effective}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-900/70 text-slate-300 border border-slate-700/60">
      <Lock className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
      {effective}
    </span>
  );
};
