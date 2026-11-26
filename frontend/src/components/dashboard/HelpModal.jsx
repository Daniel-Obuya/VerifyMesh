import React, { useEffect } from 'react';
import {
  X,
  HelpCircle,
  ShieldCheck,
  Briefcase,
  CheckCircle2,
  MessageSquare,
} from 'lucide-react';

export const HelpModal = ({ isOpen, onClose }) => {
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-[#0d1428] rounded-2xl shadow-2xl border border-[#2b3a67] flex flex-col max-h-[90vh] overflow-hidden text-white"
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-modal-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="p-4 sm:px-6 sm:py-4 border-b border-[#1b2542] flex items-center justify-between bg-[#080d1a] shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 flex items-center justify-center shrink-0">
              <HelpCircle className="w-4 h-4" />
            </div>
            <div>
              <h3
                id="help-modal-title"
                className="text-base font-bold font-sora text-white leading-tight"
              >
                Help &amp; Guide
              </h3>
              <p className="text-[11px] text-slate-400">VerifyMesh Agent Guide</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close guide"
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-[#151f38] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-5 overflow-y-auto text-xs text-slate-300">
          <section className="space-y-2.5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-indigo-400 shrink-0" />
              <h4 className="font-semibold text-white text-xs sm:text-sm">
                How Task Eligibility Works
              </h4>
            </div>
            <p className="leading-relaxed text-slate-300">
              VerifyMesh evaluates eligibility deterministically <strong className="text-white">per task</strong> across three mandatory gates:
            </p>
            <ol className="space-y-2 pl-4 list-decimal text-slate-300 leading-relaxed">
              <li>
                <strong className="text-white">Verified Experience</strong> &mdash; Verified work history months on{' '}
                <span className="text-indigo-300 font-medium">My Profile</span> meeting the task&apos;s minimum requirement.
              </li>
              <li>
                <strong className="text-white">Verified Certifications</strong> &mdash; Mandatory certifications uploaded and verified for the opportunity.
              </li>
              <li>
                <strong className="text-white">Required Assessments</strong> &mdash; Passing each mandatory topic assessment for that task at or above its configured passing threshold (retakes are available if you do not pass).
              </li>
            </ol>
          </section>

          <section className="space-y-2.5 pt-1 border-t border-[#1b2542]/80">
            <div className="flex items-center gap-2 pt-2">
              <Briefcase className="w-4 h-4 text-emerald-400 shrink-0" />
              <h4 className="font-semibold text-white text-xs sm:text-sm">
                Application &amp; Assignment Lifecycle
              </h4>
            </div>
            <ul className="space-y-2.5 leading-relaxed">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-indigo-400 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-white">Available Tasks</strong> &mdash; Open any opportunity to review responsibilities, deliverables, tools, schedule, and compensation, complete any missing qualification gates, and apply once eligible.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-white">My Applications</strong> &mdash; Track progress through{' '}
                  <span className="text-white font-medium">Applied &rarr; Under Review &rarr; Shortlisted</span> while a Workforce Officer reviews eligible applicants.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-white">Assigned Tasks</strong> &mdash; Once formally selected by a Workforce Officer, your confirmed assignment appears under{' '}
                  <span className="text-emerald-300 font-medium">Assigned Tasks</span>. Open{' '}
                  <span className="text-white font-medium">View Assignment Details</span> for deliverables, targets, compensation terms, and assignment instructions. Completed and cancelled assignments are preserved in your history.
                </span>
              </li>
            </ul>
          </section>

          <div className="p-3.5 bg-[#0e162d] border border-[#232f52] rounded-xl text-slate-300 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-indigo-400">
              <MessageSquare className="w-3.5 h-3.5 shrink-0" />
              <span>Need further assistance?</span>
            </div>
            <p className="text-slate-400 text-[11px] leading-relaxed">
              Contact VerifyMesh Support at support@verifymesh.io or coordinate with your assigned Workforce Officer.
            </p>
          </div>
        </div>

        <div className="p-4 sm:px-6 border-t border-[#1b2542] flex justify-end bg-[#080d1a]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-400 hover:text-white rounded-xl hover:bg-[#151f38] transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
