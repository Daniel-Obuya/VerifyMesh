import {
  CheckCircle2,
  Clock,
  AlertCircle,
  XCircle,
  CircleDashed,
  ShieldCheck,
  MinusCircle,
} from 'lucide-react';

export const formatDateDisplay = (dateStr) => {
  if (!dateStr) return null;
  const raw = String(dateStr).trim();
  if (!raw) return null;
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T00:00:00`)
    : new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
};

const QUALIFICATION_META = {
  Passed: {
    label: 'Passed',
    icon: CheckCircle2,
    className: 'bg-emerald-950/60 text-emerald-400 border-emerald-500/40',
    iconClassName: 'text-emerald-400',
  },
  Verified: {
    label: 'Verified',
    icon: ShieldCheck,
    className: 'bg-emerald-950/60 text-emerald-400 border-emerald-500/40',
    iconClassName: 'text-emerald-400',
  },
  'In Progress': {
    label: 'In Progress',
    icon: Clock,
    className: 'bg-indigo-950/60 text-indigo-300 border-indigo-500/40',
    iconClassName: 'text-indigo-400',
  },
  'Partially Completed': {
    label: 'In Progress',
    icon: Clock,
    className: 'bg-indigo-950/60 text-indigo-300 border-indigo-500/40',
    iconClassName: 'text-indigo-400',
  },
  'Pending Verification': {
    label: 'Pending Verification',
    icon: Clock,
    className: 'bg-amber-950/60 text-amber-300 border-amber-500/40',
    iconClassName: 'text-amber-400',
  },
  Failed: {
    label: 'Failed',
    icon: XCircle,
    className: 'bg-rose-950/60 text-rose-400 border-rose-500/40',
    iconClassName: 'text-rose-400',
  },
  Rejected: {
    label: 'Rejected',
    icon: XCircle,
    className: 'bg-rose-950/60 text-rose-400 border-rose-500/40',
    iconClassName: 'text-rose-400',
  },
  'Not Started': {
    label: 'Not Started',
    icon: CircleDashed,
    className: 'bg-slate-900/80 text-slate-300 border-slate-600/50',
    iconClassName: 'text-slate-400',
  },
  'Assessment Needed': {
    label: 'Not Started',
    icon: CircleDashed,
    className: 'bg-slate-900/80 text-slate-300 border-slate-600/50',
    iconClassName: 'text-slate-400',
  },
  Missing: {
    label: 'Outstanding',
    icon: AlertCircle,
    className: 'bg-amber-950/60 text-amber-300 border-amber-500/40',
    iconClassName: 'text-amber-400',
  },
  Insufficient: {
    label: 'Outstanding',
    icon: AlertCircle,
    className: 'bg-amber-950/60 text-amber-300 border-amber-500/40',
    iconClassName: 'text-amber-400',
  },
  Outstanding: {
    label: 'Outstanding',
    icon: AlertCircle,
    className: 'bg-amber-950/60 text-amber-300 border-amber-500/40',
    iconClassName: 'text-amber-400',
  },
  'Not Required': {
    label: 'Not Required',
    icon: MinusCircle,
    className: 'bg-slate-900/50 text-slate-400 border-slate-700/50',
    iconClassName: 'text-slate-500',
  },
};

export const getQualificationStatusMeta = (rawStatus) => {
  const key = String(rawStatus || 'Not Started').trim();
  return (
    QUALIFICATION_META[key] || {
      label: key,
      icon: AlertCircle,
      className: 'bg-slate-900/70 text-slate-300 border-slate-700/60',
      iconClassName: 'text-slate-400',
    }
  );
};
