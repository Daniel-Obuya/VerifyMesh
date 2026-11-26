import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  Clock,
  AlertCircle,
  ShieldCheck,
  Award,
  Calendar,
  DollarSign,
  Users,
  Globe,
  Building,
  MapPin,
  Eye,
  Save,
  Send,
  X,
  Plus,
  CheckCircle2,
  FileText,
  Trash2,
  Search,
  Wrench,
  Target,
  ListChecks,
  Layers,
  CalendarClock,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { adminService } from '../services/adminService';

const SECTION_LINKS = [
  { id: 'section-a', code: 'A', label: 'Overview & Purpose' },
  { id: 'section-b', code: 'B', label: 'Responsibilities & Deliverables' },
  { id: 'section-c', code: 'C', label: 'Skills & Tools' },
  { id: 'section-d', code: 'D', label: 'Arrangement & Schedule' },
  { id: 'section-e', code: 'E', label: 'Compensation & Positions' },
  { id: 'section-f', code: 'F', label: 'Eligibility & Assessments' },
];

const DURATION_PRESETS = [
  '1 month',
  '3 months',
  '6 months',
  '12 months',
  'Ongoing / Milestone-based',
];

const PAYMENT_FREQUENCY_PRESETS = [
  'Weekly',
  'Bi-weekly',
  'Monthly',
  'Upon Milestone',
  'Per Completed Task',
];

const BASE_CURRENCIES = [
  { code: 'KES', label: 'KES (Kenyan Shilling)' },
  { code: 'USD', label: 'USD (US Dollar)' },
  { code: 'EUR', label: 'EUR (Euro)' },
  { code: 'GBP', label: 'GBP (British Pound)' },
];

const FIELD_ORDER = [
  'task_name',
  'category_id',
  'description',
  'deliverables_structured',
  'location',
  'application_deadline',
  'hourly_rate_min',
  'hourly_rate_max',
  'fixed_budget',
  'compensation_amount',
  'positions_count',
  'required_topic_ids',
  'topic_passing_scores',
];

const makeDeliverableRow = (overrides = {}) => ({
  id: `deliv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  description: '',
  target_quantity: '',
  measurement_unit: '',
  reporting_period: '',
  notes: '',
  ...overrides,
});

const parseLegacyLines = (text) => {
  if (!text || typeof text !== 'string') return [];
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*[-*•]\s*/, '').trim())
    .filter(Boolean);
};

export const CreateTaskPage = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { taskId } = useParams();
  const isEditMode = Boolean(taskId);

  // Loading & Metadata
  const [isLoading, setIsLoading] = useState(isEditMode);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittingTarget, setSubmittingTarget] = useState(null);
  const [metadata, setMetadata] = useState({
    categories: [],
    certifications: [],
    skills: [],
    exams: [],
    topics: [],
  });
  const [formError, setFormError] = useState(null);
  const [formSuccess, setFormSuccess] = useState(null);
  const [inlineErrors, setInlineErrors] = useState({});
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [isDirty, setIsDirty] = useState(false);
  const [assignedCount, setAssignedCount] = useState(0);

  // Modals
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Dynamic input drafts & filters
  const [certSearch, setCertSearch] = useState('');
  const [newResponsibility, setNewResponsibility] = useState('');
  const [newMandatorySkill, setNewMandatorySkill] = useState('');
  const [newPreferredSkill, setNewPreferredSkill] = useState('');
  const [showAllSkillCategories, setShowAllSkillCategories] = useState(false);
  const [newTool, setNewTool] = useState('');

  // Error summary ref for accessibility
  const errorSummaryRef = useRef(null);

  // Form State
  const [formData, setFormData] = useState({
    task_name: '',
    employer_name: '',
    category_id: '',
    role_purpose: '',
    description: '',
    intended_outcome: '',
    target_stakeholders: '',
    responsibilities: [],
    deliverables_structured: [],
    legacy_deliverables: '',
    mandatory_skills: [],
    preferred_skills: [],
    tools_and_resources: [],
    work_arrangement: 'Remote',
    location: '',
    working_hours: '',
    expected_duration: '',
    start_date: '',
    application_deadline: '',
    work_conditions: '',
    payment_type: 'Hourly',
    currency: 'KES',
    hourly_rate_min: '',
    hourly_rate_max: '',
    fixed_budget: '',
    compensation_amount: '',
    payment_frequency: '',
    payment_terms: '',
    positions_count: 1,
    minimum_experience_months: 0,
    required_certification_ids: [],
    exam_required: false,
    exam_id: null,
    required_topics_map: {},
    status: 'ACTIVE',
  });

  // Fetch Metadata & Existing Task (if edit mode)
  useEffect(() => {
    let isMounted = true;

    const loadPageData = async () => {
      try {
        const metaRes = await adminService.getTaskMetadata();
        if (isMounted && metaRes?.data) {
          setMetadata(metaRes.data);
        }

        if (isEditMode) {
          const taskRes = await adminService.getTask(taskId);
          if (isMounted && taskRes?.data) {
            const t = taskRes.data;

            // Hydrate responsibilities
            const responsibilitiesArr = Array.isArray(t.responsibilities)
              ? t.responsibilities.map((r) => String(r).trim()).filter(Boolean)
              : [];

            // Hydrate structured deliverables + preserve legacy deliverables text
            const structuredDelivs = Array.isArray(t.deliverables_structured)
              ? t.deliverables_structured.map((d, idx) =>
                  makeDeliverableRow({
                    id: `deliv-init-${idx}-${Date.now()}`,
                    description: d?.description || '',
                    target_quantity:
                      d?.target_quantity != null && d.target_quantity !== ''
                        ? String(d.target_quantity)
                        : '',
                    measurement_unit: d?.measurement_unit || '',
                    reporting_period: d?.reporting_period || '',
                    notes: d?.notes || '',
                  })
                )
              : [];

            // Hydrate mandatory & preferred skills safely
            let mandatorySkills = [];
            let preferredSkills = [];
            const spec = t.skills_specification;
            if (
              spec &&
              ((Array.isArray(spec.mandatory) && spec.mandatory.length > 0) ||
                (Array.isArray(spec.preferred) && spec.preferred.length > 0))
            ) {
              mandatorySkills = (spec.mandatory || []).map((s) => String(s).trim()).filter(Boolean);
              preferredSkills = (spec.preferred || []).map((s) => String(s).trim()).filter(Boolean);
            } else if (Array.isArray(t.task_skills) && t.task_skills.length > 0) {
              t.task_skills.forEach((sk) => {
                const name = String(sk?.skill_name || '').trim();
                if (!name) return;
                if (sk.is_mandatory === false || sk.is_mandatory === 0) {
                  preferredSkills.push(name);
                } else {
                  mandatorySkills.push(name);
                }
              });
            } else if (t.required_skills) {
              mandatorySkills = String(t.required_skills)
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean);
            }

            // Hydrate tools & resources
            const toolsArr = Array.isArray(t.tools_and_resources)
              ? t.tools_and_resources.map((tool) => String(tool).trim()).filter(Boolean)
              : [];

            // Hydrate certifications
            let certIds = [];
            if (Array.isArray(t.required_certification_ids) && t.required_certification_ids.length > 0) {
              certIds = t.required_certification_ids.map(String);
            } else if (t.required_certification_id) {
              certIds = [String(t.required_certification_id)];
            }

            // Hydrate per-topic assessment map with custom thresholds & mandate flag
            const topicsMap = {};
            if (Array.isArray(t.required_topics_config) && t.required_topics_config.length > 0) {
              t.required_topics_config.forEach((cfg) => {
                if (!cfg?.topic_id) return;
                const effectiveThreshold =
                  cfg.custom_passing_score != null
                    ? cfg.custom_passing_score
                    : cfg.passing_score;
                topicsMap[String(cfg.topic_id)] = {
                  is_mandatory: cfg.is_mandatory !== false && cfg.is_mandatory !== 0,
                  passing_score:
                    effectiveThreshold != null ? String(effectiveThreshold) : '',
                };
              });
            } else if (Array.isArray(t.topics) && t.topics.length > 0) {
              t.topics.forEach((top) => {
                if (!top?.topic_id) return;
                const effectiveThreshold =
                  top.custom_passing_score != null
                    ? top.custom_passing_score
                    : top.passing_score;
                topicsMap[String(top.topic_id)] = {
                  is_mandatory: top.is_mandatory !== false && top.is_mandatory !== 0,
                  passing_score:
                    effectiveThreshold != null ? String(effectiveThreshold) : '',
                };
              });
            } else if (Array.isArray(t.required_topic_ids) && t.required_topic_ids.length > 0) {
              t.required_topic_ids.forEach((tid) => {
                topicsMap[String(tid)] = {
                  is_mandatory: true,
                  passing_score: '',
                };
              });
            }

            const paymentType = t.payment_type || 'Hourly';
            const fixedBudgetVal =
              t.fixed_budget != null
                ? String(t.fixed_budget)
                : paymentType === 'Fixed Budget' && t.compensation_amount != null
                  ? String(t.compensation_amount)
                  : '';
            const compAmountVal =
              t.compensation_amount != null
                ? String(t.compensation_amount)
                : ['Daily', 'Task-Based'].includes(paymentType) && t.fixed_budget != null
                  ? String(t.fixed_budget)
                  : '';

            setAssignedCount(Number(t.assigned_count || 0));
            setFormData({
              task_name: t.task_name || '',
              employer_name: t.employer_name || '',
              category_id: t.category_id ? String(t.category_id) : '',
              role_purpose: t.role_purpose || '',
              description: t.description || '',
              intended_outcome: t.intended_outcome || '',
              target_stakeholders: t.target_stakeholders || '',
              responsibilities: responsibilitiesArr,
              deliverables_structured: structuredDelivs,
              legacy_deliverables: t.deliverables || '',
              mandatory_skills: mandatorySkills,
              preferred_skills: preferredSkills,
              tools_and_resources: toolsArr,
              work_arrangement: t.work_arrangement || 'Remote',
              location: t.location || '',
              working_hours: t.working_hours || '',
              expected_duration: t.expected_duration || '',
              start_date: t.start_date ? String(t.start_date).split('T')[0] : '',
              application_deadline: t.application_deadline
                ? String(t.application_deadline).split('T')[0]
                : '',
              work_conditions: t.work_conditions || '',
              payment_type: paymentType,
              currency: t.currency || 'KES',
              hourly_rate_min: t.hourly_rate_min != null ? String(t.hourly_rate_min) : '',
              hourly_rate_max: t.hourly_rate_max != null ? String(t.hourly_rate_max) : '',
              fixed_budget: fixedBudgetVal,
              compensation_amount: compAmountVal,
              payment_frequency: t.payment_frequency || '',
              payment_terms: t.payment_terms || '',
              positions_count: t.positions_count || 1,
              minimum_experience_months: Number(t.minimum_experience_months || 0),
              required_certification_ids: certIds,
              exam_required: Boolean(t.exam_required),
              exam_id: t.exam_id || null,
              required_topics_map: topicsMap,
              status: t.status || 'ACTIVE',
            });
          }
        }
      } catch (err) {
        if (isMounted) {
          setFormError(
            err?.response?.data?.error ||
              'Failed to load form prerequisites. Please verify server connection.'
          );
        }
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    loadPageData();

    return () => {
      isMounted = false;
    };
  }, [taskId, isEditMode]);

  // Clear inline error & update form state
  const clearInlineError = (field) => {
    if (inlineErrors[field]) {
      setInlineErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const updateField = (field, value) => {
    setIsDirty(true);
    setFormData((prev) => ({ ...prev, [field]: value }));
    clearInlineError(field);
  };

  // Responsibilities Handlers
  const handleAddResponsibility = () => {
    const trimmed = newResponsibility.trim();
    if (!trimmed) return;
    const exists = formData.responsibilities.some(
      (item) => item.toLowerCase() === trimmed.toLowerCase()
    );
    if (!exists) {
      updateField('responsibilities', [...formData.responsibilities, trimmed]);
    }
    setNewResponsibility('');
  };

  const handleUpdateResponsibility = (idx, value) => {
    setIsDirty(true);
    setFormData((prev) => {
      const next = [...prev.responsibilities];
      next[idx] = value;
      return { ...prev, responsibilities: next };
    });
  };

  const handleRemoveResponsibility = (idx) => {
    updateField(
      'responsibilities',
      formData.responsibilities.filter((_, i) => i !== idx)
    );
  };

  // Structured Deliverables Handlers
  const handleAddDeliverable = () => {
    updateField('deliverables_structured', [
      ...formData.deliverables_structured,
      makeDeliverableRow(),
    ]);
  };

  const handleUpdateDeliverable = (rowId, key, value) => {
    setIsDirty(true);
    setFormData((prev) => ({
      ...prev,
      deliverables_structured: prev.deliverables_structured.map((row) =>
        row.id === rowId ? { ...row, [key]: value } : row
      ),
    }));
    clearInlineError('deliverables_structured');
  };

  const handleRemoveDeliverable = (rowId) => {
    updateField(
      'deliverables_structured',
      formData.deliverables_structured.filter((row) => row.id !== rowId)
    );
    clearInlineError('deliverables_structured');
  };

  const handleConvertLegacyDeliverables = () => {
    const lines = parseLegacyLines(formData.legacy_deliverables);
    if (lines.length === 0) return;
    const converted = lines.map((line) => makeDeliverableRow({ description: line }));
    updateField('deliverables_structured', [
      ...formData.deliverables_structured,
      ...converted,
    ]);
  };

  // Skills Handlers (Mandatory & Preferred, deduplicated case-insensitively across both lists)
  const addSkillToGroup = (targetGroup, rawSkillName) => {
    const trimmed = String(rawSkillName || '').trim();
    if (!trimmed) return;
    const lower = trimmed.toLowerCase();

    setIsDirty(true);
    setFormData((prev) => {
      const nextMandatory = prev.mandatory_skills.filter((s) => s.toLowerCase() !== lower);
      const nextPreferred = prev.preferred_skills.filter((s) => s.toLowerCase() !== lower);

      if (targetGroup === 'mandatory') {
        nextMandatory.push(trimmed);
      } else {
        nextPreferred.push(trimmed);
      }

      return {
        ...prev,
        mandatory_skills: nextMandatory,
        preferred_skills: nextPreferred,
      };
    });
  };

  const removeSkillFromGroup = (targetGroup, skillName) => {
    const lower = skillName.toLowerCase();
    const field = targetGroup === 'mandatory' ? 'mandatory_skills' : 'preferred_skills';
    updateField(
      field,
      formData[field].filter((s) => s.toLowerCase() !== lower)
    );
  };

  // Tools & Resources Handlers
  const handleAddTool = () => {
    const trimmed = newTool.trim();
    if (!trimmed) return;
    const exists = formData.tools_and_resources.some(
      (item) => item.toLowerCase() === trimmed.toLowerCase()
    );
    if (!exists) {
      updateField('tools_and_resources', [...formData.tools_and_resources, trimmed]);
    }
    setNewTool('');
  };

  const handleRemoveTool = (toolName) => {
    const lower = toolName.toLowerCase();
    updateField(
      'tools_and_resources',
      formData.tools_and_resources.filter((t) => t.toLowerCase() !== lower)
    );
  };

  // Certification Multi-select Handlers
  const handleToggleCertification = (certId) => {
    const idStr = String(certId);
    const exists = formData.required_certification_ids.includes(idStr);
    if (exists) {
      updateField(
        'required_certification_ids',
        formData.required_certification_ids.filter((id) => id !== idStr)
      );
    } else {
      updateField('required_certification_ids', [
        ...formData.required_certification_ids,
        idStr,
      ]);
    }
  };

  const handleClearCertifications = () => {
    updateField('required_certification_ids', []);
  };

  // Assessment Topic Handlers (with per-topic threshold & mandate control)
  const handleToggleTopic = (topic) => {
    const idStr = String(topic.topic_id);
    setIsDirty(true);
    setFormData((prev) => {
      const nextMap = { ...prev.required_topics_map };
      if (nextMap[idStr]) {
        delete nextMap[idStr];
      } else {
        nextMap[idStr] = {
          is_mandatory: true,
          passing_score: topic.passing_score != null ? String(topic.passing_score) : '70',
        };
      }
      return { ...prev, required_topics_map: nextMap };
    });
    clearInlineError('required_topic_ids');
    clearInlineError('topic_passing_scores');
  };

  const handleUpdateTopicConfig = (topicId, patch) => {
    const idStr = String(topicId);
    setIsDirty(true);
    setFormData((prev) => {
      const current = prev.required_topics_map[idStr] || {
        is_mandatory: true,
        passing_score: '70',
      };
      return {
        ...prev,
        required_topics_map: {
          ...prev.required_topics_map,
          [idStr]: { ...current, ...patch },
        },
      };
    });
    clearInlineError('topic_passing_scores');
  };

  // Quick Preset for Application Deadline
  const setDeadlinePreset = (days) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    updateField('application_deadline', d.toISOString().split('T')[0]);
  };

  // Validate form client-side
  const validateForm = (isPublishing = true) => {
    const errors = {};

    if (!formData.task_name.trim()) {
      errors.task_name = 'Task title is required.';
    } else if (formData.task_name.trim().length < 5) {
      errors.task_name = 'Task title must be at least 5 characters.';
    } else {
      const generic = ['task 1', 'task 2', 'test', 'test task', 'new task', 'sample task', 'task', 'untitled'];
      if (generic.includes(formData.task_name.trim().toLowerCase())) {
        errors.task_name = 'Task title is too generic. Provide a descriptive title.';
      }
    }

    if (!formData.category_id) {
      errors.category_id = 'Task category is required.';
    }

    // Validate deliverables target quantities & incomplete deliverable rows
    for (let i = 0; i < formData.deliverables_structured.length; i += 1) {
      const row = formData.deliverables_structured[i];
      const hasMeta =
        String(row.target_quantity ?? '').trim() !== '' ||
        row.measurement_unit.trim() !== '' ||
        row.reporting_period.trim() !== '' ||
        row.notes.trim() !== '';
      if (!row.description.trim() && hasMeta) {
        errors.deliverables_structured = `Deliverable #${i + 1} has target details without a description. Add a description or remove the row.`;
        break;
      }
      if (String(row.target_quantity ?? '').trim() !== '') {
        const qty = Number(row.target_quantity);
        if (Number.isNaN(qty) || qty < 0) {
          errors.deliverables_structured = `Deliverable #${i + 1} target quantity must be zero or a positive number.`;
          break;
        }
      }
    }

    // Validate per-topic passing thresholds
    const selectedTopicIds = Object.keys(formData.required_topics_map);
    if (formData.exam_required && selectedTopicIds.length > 0) {
      for (const tid of selectedTopicIds) {
        const rawScore = String(formData.required_topics_map[tid]?.passing_score ?? '').trim();
        if (rawScore !== '') {
          const parsed = Number(rawScore);
          if (Number.isNaN(parsed) || parsed < 1 || parsed > 100) {
            errors.topic_passing_scores = 'Each selected topic passing threshold must be between 1% and 100%.';
            break;
          }
        }
      }
    }

    const posRaw = String(formData.positions_count ?? '').trim();
    const posNum = Number(posRaw);
    if (!posRaw || !Number.isInteger(posNum) || posNum < 1) {
      errors.positions_count = 'Available positions must be a positive whole number (at least 1).';
    } else if (isEditMode && assignedCount > 0 && posNum < assignedCount) {
      errors.positions_count = `Cannot reduce positions below ${assignedCount} currently assigned agent(s).`;
    }

    if (isPublishing) {
      if (!formData.description.trim()) {
        errors.description = 'Detailed task description is required.';
      } else if (formData.description.trim().length < 20) {
        errors.description = 'Description must be at least 20 characters.';
      }

      if (['Hybrid', 'On-site'].includes(formData.work_arrangement) && !formData.location.trim()) {
        errors.location = `Location is required for ${formData.work_arrangement} work arrangement.`;
      }

      if (formData.payment_type === 'Hourly') {
        const minRate = parseFloat(formData.hourly_rate_min);
        const maxRate = parseFloat(formData.hourly_rate_max);

        if (!formData.hourly_rate_min || Number.isNaN(minRate) || minRate <= 0) {
          errors.hourly_rate_min = 'Valid minimum hourly rate is required.';
        }
        if (formData.hourly_rate_max && !Number.isNaN(maxRate) && maxRate < minRate) {
          errors.hourly_rate_max = 'Maximum hourly rate cannot be less than minimum rate.';
        }
      } else if (formData.payment_type === 'Fixed Budget') {
        const budget = parseFloat(formData.fixed_budget);
        if (!formData.fixed_budget || Number.isNaN(budget) || budget <= 0) {
          errors.fixed_budget = 'Valid total fixed budget is required.';
        }
      } else if (formData.payment_type === 'Daily' || formData.payment_type === 'Task-Based') {
        const amt = parseFloat(formData.compensation_amount);
        if (!formData.compensation_amount || Number.isNaN(amt) || amt <= 0) {
          errors.compensation_amount =
            formData.payment_type === 'Daily'
              ? 'Valid daily rate is required.'
              : 'Valid per-task compensation amount is required.';
        }
      }

      if (!formData.application_deadline) {
        errors.application_deadline = 'Application deadline is required when publishing.';
      } else {
        const deadlineDate = new Date(`${formData.application_deadline}T00:00:00`);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        if (deadlineDate < today) {
          errors.application_deadline = 'Application deadline must be today or a future date.';
        }
      }

      if (formData.exam_required && selectedTopicIds.length === 0) {
        errors.required_topic_ids = 'Please select at least one assessment topic required for this task.';
      }
    }

    setInlineErrors(errors);

    const errorKeys = Object.keys(errors);
    if (errorKeys.length > 0) {
      const firstKey = FIELD_ORDER.find((k) => errors[k]) || errorKeys[0];
      setLiveAnnouncement(`Form has ${errorKeys.length} validation error(s). ${errors[firstKey]}`);
      requestAnimationFrame(() => {
        const targetEl = document.getElementById(`field-${firstKey}`);
        if (targetEl && typeof targetEl.focus === 'function') {
          targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          targetEl.focus({ preventScroll: true });
        } else if (errorSummaryRef.current) {
          errorSummaryRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
          errorSummaryRef.current.focus({ preventScroll: true });
        }
      });
    }

    return errorKeys.length === 0;
  };

  // Match typed skill names against metadata.skills so task_skills catalogue links stay in sync
  const resolveCatalogueSkillIds = (mandatoryList, preferredList) => {
    const catalogueByName = new Map();
    (metadata.skills || []).forEach((sk) => {
      if (sk?.skill_name && sk?.skill_id) {
        catalogueByName.set(String(sk.skill_name).trim().toLowerCase(), parseInt(sk.skill_id, 10));
      }
    });

    const requiredSkillIds = [];
    const mandatorySkillIds = [];

    mandatoryList.forEach((name) => {
      const matchedId = catalogueByName.get(name.toLowerCase());
      if (matchedId) {
        if (!requiredSkillIds.includes(matchedId)) requiredSkillIds.push(matchedId);
        if (!mandatorySkillIds.includes(matchedId)) mandatorySkillIds.push(matchedId);
      }
    });

    preferredList.forEach((name) => {
      const matchedId = catalogueByName.get(name.toLowerCase());
      if (matchedId && !requiredSkillIds.includes(matchedId)) {
        requiredSkillIds.push(matchedId);
      }
    });

    return { requiredSkillIds, mandatorySkillIds };
  };

  // Submit Handler: Draft or Publish
  const handleSubmit = async (targetStatus) => {
    setFormError(null);
    setFormSuccess(null);

    const isPublishing = targetStatus === 'ACTIVE';
    if (!validateForm(isPublishing)) {
      setFormError('Please review and correct the highlighted fields before submitting.');
      return;
    }

    setIsSubmitting(true);
    setSubmittingTarget(targetStatus);

    try {
      const cleanResponsibilities = formData.responsibilities
        .map((r) => r.trim())
        .filter(Boolean);

      const cleanDeliverables = formData.deliverables_structured
        .filter((d) => d.description && d.description.trim())
        .map((d) => ({
          description: d.description.trim(),
          target_quantity:
            String(d.target_quantity ?? '').trim() !== ''
              ? Number(d.target_quantity)
              : null,
          measurement_unit: d.measurement_unit.trim() || null,
          reporting_period: d.reporting_period.trim() || null,
          notes: d.notes.trim() || null,
        }));

      const cleanMandatorySkills = formData.mandatory_skills
        .map((s) => s.trim())
        .filter(Boolean);
      const cleanPreferredSkills = formData.preferred_skills
        .map((s) => s.trim())
        .filter(Boolean);
      const { requiredSkillIds, mandatorySkillIds } = resolveCatalogueSkillIds(
        cleanMandatorySkills,
        cleanPreferredSkills
      );

      const cleanTools = formData.tools_and_resources
        .map((t) => t.trim())
        .filter(Boolean);

      const topicIds = Object.keys(formData.required_topics_map)
        .map((id) => parseInt(id, 10))
        .filter(Boolean);

      const topicConfigs = formData.exam_required
        ? topicIds.map((tid) => {
            const cfg = formData.required_topics_map[String(tid)] || {};
            const rawPass = String(cfg.passing_score ?? '').trim();
            return {
              topic_id: tid,
              is_mandatory: cfg.is_mandatory !== false,
              passing_score: rawPass !== '' ? Number(rawPass) : null,
            };
          })
        : [];

      const payType = formData.payment_type;
      const hourlyMin =
        payType === 'Hourly' && formData.hourly_rate_min
          ? parseFloat(formData.hourly_rate_min)
          : null;
      const hourlyMax =
        payType === 'Hourly' && formData.hourly_rate_max
          ? parseFloat(formData.hourly_rate_max)
          : null;
      const fixedBudget =
        payType === 'Fixed Budget' && formData.fixed_budget
          ? parseFloat(formData.fixed_budget)
          : null;
      const compAmount =
        ['Daily', 'Task-Based'].includes(payType) && formData.compensation_amount
          ? parseFloat(formData.compensation_amount)
          : payType === 'Fixed Budget'
            ? fixedBudget
            : payType === 'Hourly'
              ? hourlyMin
              : null;

      const payload = {
        task_name: formData.task_name.trim(),
        employer_name: formData.employer_name.trim() || null,
        category_id: parseInt(formData.category_id, 10),
        role_purpose: formData.role_purpose.trim() || null,
        description: formData.description.trim(),
        intended_outcome: formData.intended_outcome.trim() || null,
        target_stakeholders: formData.target_stakeholders.trim() || null,
        responsibilities: cleanResponsibilities,
        deliverables_structured: cleanDeliverables,
        deliverables:
          cleanDeliverables.length > 0
            ? null
            : formData.legacy_deliverables.trim() || null,
        skills_specification: {
          mandatory: cleanMandatorySkills,
          preferred: cleanPreferredSkills,
        },
        required_skills: [...cleanMandatorySkills, ...cleanPreferredSkills],
        required_skill_ids: requiredSkillIds,
        mandatory_skill_ids: mandatorySkillIds,
        tools_and_resources: cleanTools,
        work_arrangement: formData.work_arrangement,
        location: formData.location.trim() || null,
        working_hours: formData.working_hours.trim() || null,
        expected_duration: formData.expected_duration.trim() || null,
        start_date: formData.start_date || null,
        application_deadline: formData.application_deadline || null,
        work_conditions: formData.work_conditions.trim() || null,
        payment_type: payType,
        currency: (formData.currency || 'KES').trim().toUpperCase(),
        hourly_rate_min: hourlyMin,
        hourly_rate_max: hourlyMax,
        fixed_budget: fixedBudget,
        compensation_amount: compAmount,
        payment_frequency: formData.payment_frequency.trim() || null,
        payment_terms: formData.payment_terms.trim() || null,
        positions_count: parseInt(formData.positions_count, 10) || 1,
        minimum_experience_months: parseInt(formData.minimum_experience_months, 10) || 0,
        required_certification_ids: formData.required_certification_ids
          .map((id) => parseInt(id, 10))
          .filter(Boolean),
        required_certification_id:
          formData.required_certification_ids.length > 0
            ? parseInt(formData.required_certification_ids[0], 10)
            : null,
        exam_required: Boolean(formData.exam_required),
        exam_id: formData.exam_required ? formData.exam_id : null,
        required_topic_ids: formData.exam_required ? topicIds : [],
        required_topics_config: topicConfigs,
        status: targetStatus,
      };

      if (isEditMode) {
        const res = await adminService.updateTask(taskId, payload);
        const savedStatus = res?.data?.status || targetStatus;
        setFormSuccess(`Task #${taskId} updated successfully (${savedStatus}).`);
        setLiveAnnouncement(`Task #${taskId} updated successfully.`);
      } else {
        const res = await adminService.createTask(payload);
        const newId = res?.data?.task_id;
        setFormSuccess(
          newId
            ? `Task #${newId} created successfully (${targetStatus}).`
            : `Task created successfully (${targetStatus}).`
        );
        setLiveAnnouncement('Task created successfully.');
      }

      setIsDirty(false);

      setTimeout(() => {
        navigate('/workforce/dashboard?tab=tasks');
      }, 1000);
    } catch (err) {
      const message =
        err.response?.data?.error || err.message || 'Operation failed. Please try again.';
      setFormError(message);
      setLiveAnnouncement(message);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setIsSubmitting(false);
      setSubmittingTarget(null);
    }
  };

  // Safe Cancel handler
  const handleCancelClick = () => {
    if (isDirty) {
      setIsCancelModalOpen(true);
    } else {
      navigate('/workforce/dashboard?tab=tasks');
    }
  };

  const scrollToSection = (sectionId) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // Selected Category & Metadata Lookups
  const selectedCategory = metadata.categories.find(
    (c) => String(c.category_id) === String(formData.category_id)
  );

  const selectedCerts = useMemo(() => {
    return (metadata.certifications || []).filter((c) =>
      formData.required_certification_ids.includes(String(c.certification_id))
    );
  }, [metadata.certifications, formData.required_certification_ids]);

  const filteredCerts = useMemo(() => {
    if (!certSearch.trim()) return metadata.certifications || [];
    const term = certSearch.toLowerCase();
    return (metadata.certifications || []).filter(
      (c) =>
        c.certification_name?.toLowerCase().includes(term) ||
        c.description?.toLowerCase().includes(term)
    );
  }, [metadata.certifications, certSearch]);

  const availableTopics = useMemo(() => {
    if (metadata.topics && metadata.topics.length > 0) {
      return metadata.topics;
    }
    return (metadata.exams || []).map((e) => ({
      topic_id: e.exam_id,
      topic_name: e.exam_name,
      category_name: e.category_name,
      description: e.description,
      passing_score: e.passing_score || 70.0,
      estimated_minutes: 15,
    }));
  }, [metadata.topics, metadata.exams]);

  const selectedTopics = useMemo(() => {
    return availableTopics
      .filter((top) => Boolean(formData.required_topics_map[String(top.topic_id)]))
      .map((top) => {
        const cfg = formData.required_topics_map[String(top.topic_id)] || {};
        const threshold =
          String(cfg.passing_score ?? '').trim() !== ''
            ? Number(cfg.passing_score)
            : Number(top.passing_score || 70);
        return {
          ...top,
          configured_passing_score: threshold,
          is_mandatory: cfg.is_mandatory !== false,
        };
      });
  }, [availableTopics, formData.required_topics_map]);

  const suggestedSkills = useMemo(() => {
    const all = metadata.skills || [];
    const existingSet = new Set([
      ...formData.mandatory_skills.map((s) => s.toLowerCase()),
      ...formData.preferred_skills.map((s) => s.toLowerCase()),
    ]);
    const pool =
      !showAllSkillCategories && formData.category_id
        ? all.filter((s) => String(s.category_id) === String(formData.category_id))
        : all;
    return pool.filter((s) => !existingSet.has(String(s.skill_name || '').toLowerCase()));
  }, [
    metadata.skills,
    formData.category_id,
    formData.mandatory_skills,
    formData.preferred_skills,
    showAllSkillCategories,
  ]);

  const currencyOptions = useMemo(() => {
    const list = [...BASE_CURRENCIES];
    const curr = (formData.currency || '').trim().toUpperCase();
    if (curr && !list.some((item) => item.code === curr)) {
      list.push({ code: curr, label: curr });
    }
    return list;
  }, [formData.currency]);

  const previewPayoutText = useMemo(() => {
    const curr = (formData.currency || 'KES').toUpperCase();
    if (formData.payment_type === 'Hourly') {
      if (!formData.hourly_rate_min) return 'Hourly rate pending';
      return `${curr} ${Number(formData.hourly_rate_min).toLocaleString()}${
        formData.hourly_rate_max
          ? ` – ${Number(formData.hourly_rate_max).toLocaleString()}`
          : ''
      } / hr`;
    }
    if (formData.payment_type === 'Fixed Budget') {
      return formData.fixed_budget
        ? `${curr} ${Number(formData.fixed_budget).toLocaleString()} (Fixed Budget)`
        : 'Fixed budget pending';
    }
    if (formData.payment_type === 'Daily') {
      return formData.compensation_amount
        ? `${curr} ${Number(formData.compensation_amount).toLocaleString()} / day`
        : 'Daily rate pending';
    }
    if (formData.payment_type === 'Task-Based') {
      return formData.compensation_amount
        ? `${curr} ${Number(formData.compensation_amount).toLocaleString()} / task`
        : 'Per-task rate pending';
    }
    return 'Compensation pending';
  }, [formData]);

  // Officer display name
  const rawOfficerName = user?.full_name || user?.fullName || 'Workforce Officer';
  const officerName = rawOfficerName.replace(/\s*\(Verified\)/gi, '').trim();
  const officerInitials = officerName
    ? officerName
        .split(' ')
        .filter(Boolean)
        .map((n) => n[0])
        .join('')
        .substring(0, 2)
        .toUpperCase()
    : 'WO';

  const errorEntries = Object.entries(inlineErrors);

  return (
    <div className="min-h-screen bg-[#070b14] text-[#e8ebf7] flex flex-col font-sans relative selection:bg-[#5a69f0]/40 selection:text-white">
      {/* Screen reader polite announcer for validation & submission state */}
      <div className="sr-only" aria-live="polite" role="status">
        {liveAnnouncement}
      </div>

      {/* Ambient background glows */}
      <div className="fixed inset-0 pointer-events-none z-0">
        <div className="absolute top-0 left-1/4 w-[600px] h-[400px] bg-indigo-600/6 blur-[140px] rounded-full" />
        <div className="absolute top-1/3 right-10 w-[500px] h-[350px] bg-blue-500/5 blur-[130px] rounded-full" />
      </div>

      {/* Top Header */}
      <header className="h-16 bg-[#080d1a]/95 border-b border-[#1b2542] px-6 sm:px-8 flex items-center justify-between shrink-0 sticky top-0 z-30 backdrop-blur-md">
        <div className="flex items-center gap-4">
          <Link
            to="/workforce/dashboard"
            className="flex items-center gap-2.5 text-white hover:text-indigo-300 transition-colors"
          >
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#4b5bd8] to-[#6f7dff] flex items-center justify-center p-1.5 shadow-lg shadow-indigo-500/25 shrink-0">
              <svg viewBox="0 0 28 28" fill="none" className="w-full h-full text-white" aria-hidden="true">
                <path
                  d="M6 8V18C6 20.2091 7.79086 22 10 22H20"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
                <path
                  d="M10 17L15 13L21 16"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="10" cy="17" r="2.2" fill="currentColor" />
                <circle cx="15" cy="13" r="2.2" fill="currentColor" />
                <circle cx="21" cy="16" r="2.2" fill="currentColor" />
              </svg>
            </div>
            <span className="font-sora text-base sm:text-lg font-bold text-white tracking-tight">
              VerifyMesh
            </span>
          </Link>
          <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500">
            <span>/</span>
            <span>Workforce Portal</span>
            <span>/</span>
            <span>Tasks</span>
            <span>/</span>
            <span className="font-semibold text-slate-300">
              {isEditMode ? `Edit Task #${taskId}` : 'Create New Task'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleCancelClick}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-300 hover:text-white bg-[#151f38]/60 hover:bg-[#151f38] border border-[#1e2a4a] transition-all cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Catalog
          </button>
          <div
            className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 text-white font-bold text-xs flex items-center justify-center shadow-xs"
            title={officerName}
          >
            {officerInitials}
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 py-8 px-4 sm:px-6 lg:px-8 max-w-5xl w-full mx-auto space-y-6 relative z-10">
        {/* Page Title & Status Banner */}
        <div className="bg-[#0b1020] rounded-2xl p-6 sm:p-7 border border-[#1b2542] shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-bold text-indigo-400 tracking-wider uppercase">
                WORKFORCE ALLOCATION &bull; TASK SPECIFICATION
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                  formData.status === 'ACTIVE'
                    ? 'bg-emerald-950/60 text-emerald-400 border-emerald-500/40'
                    : formData.status === 'IN_PROGRESS'
                      ? 'bg-indigo-950/60 text-indigo-300 border-indigo-500/40'
                      : 'bg-amber-950/60 text-amber-300 border-amber-500/40'
                }`}
              >
                {isEditMode ? `Mode: Editing (${formData.status})` : 'New Task Specification'}
              </span>
              {isDirty && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800/80 text-slate-300 border border-slate-600/40">
                  Unsaved Edits
                </span>
              )}
            </div>
            <h1
              id="task-spec-form-heading"
              className="text-2xl sm:text-3xl font-bold font-sora text-white mt-1.5 tracking-tight"
            >
              {isEditMode ? 'Edit Task Specification' : 'Create Task Specification'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-1">
              Define the opportunity overview, responsibilities, deliverables, required skills,
              tools, schedule, compensation, and deterministic eligibility prerequisites.
            </p>
          </div>
        </div>

        {/* Sticky Section Navigation Bar */}
        {!isLoading && (
          <nav
            aria-label="Task specification sections"
            className="sticky top-16 z-20 bg-[#080d1a]/95 backdrop-blur-md rounded-2xl border border-[#1b2542] p-2 shadow-lg overflow-x-auto"
          >
            <div className="flex items-center gap-1.5 min-w-max">
              {SECTION_LINKS.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => scrollToSection(sec.id)}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-300 hover:text-white bg-[#0d1428] hover:bg-[#151f38] border border-[#1e2a4a] hover:border-indigo-500/50 transition-all cursor-pointer flex items-center gap-1.5"
                >
                  <span className="w-4 h-4 rounded bg-indigo-500/20 text-indigo-300 font-sora font-bold text-[10px] flex items-center justify-center">
                    {sec.code}
                  </span>
                  <span>{sec.label}</span>
                </button>
              ))}
            </div>
          </nav>
        )}

        {/* Global Alert / Validation Error Summary */}
        {formError && (
          <div
            ref={errorSummaryRef}
            tabIndex={-1}
            role="alert"
            className="p-4 rounded-xl bg-rose-950/35 border border-rose-500/40 flex items-start gap-3 focus:outline-none focus:ring-2 focus:ring-rose-500/60"
          >
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1.5">
              <p className="text-sm font-semibold text-rose-200">Please review task specification</p>
              <p className="text-xs text-rose-300 leading-relaxed">{formError}</p>
              {errorEntries.length > 0 && (
                <ul className="list-disc pl-4 space-y-1 pt-1">
                  {errorEntries.map(([field, msg]) => (
                    <li key={field} className="text-xs text-rose-300">
                      <button
                        type="button"
                        onClick={() => {
                          const el = document.getElementById(`field-${field}`);
                          if (el) {
                            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            if (typeof el.focus === 'function') el.focus();
                          }
                        }}
                        className="underline hover:text-white text-left cursor-pointer"
                      >
                        {msg}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        {formSuccess && (
          <div
            role="status"
            className="p-4 rounded-xl bg-emerald-950/30 border border-emerald-500/40 flex items-start gap-3"
          >
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-emerald-200">Success</p>
              <p className="text-xs text-emerald-300 mt-0.5 leading-relaxed">{formSuccess}</p>
            </div>
          </div>
        )}

        {isLoading ? (
          <div className="py-20 text-center">
            <div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
            <p className="text-sm text-slate-400">Loading task specification and metadata...</p>
          </div>
        ) : (
          <form
            aria-labelledby="task-spec-form-heading"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              handleSubmit('ACTIVE');
            }}
            className="space-y-6"
          >
            {/* ========================================================= */}
            {/* SECTION A: TASK OVERVIEW & ROLE PURPOSE */}
            {/* ========================================================= */}
            <section
              id="section-a"
              className="scroll-mt-32 bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 sm:p-7 shadow-xl space-y-5"
            >
              <div className="flex items-center gap-2.5 pb-4 border-b border-[#1b2542]">
                <div className="w-8 h-8 rounded-lg bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 flex items-center justify-center font-bold text-xs font-sora">
                  A
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-bold font-sora text-white">
                    Task Overview &amp; Role Purpose
                  </h2>
                  <p className="text-xs text-slate-400">
                    Provide the opportunity title, optional hiring organization, detailed scope,
                    and expected role purpose.
                  </p>
                </div>
              </div>

              {/* Task Title & Employer/Organization */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="field-task_name" className="text-xs font-semibold text-slate-300">
                      Task Title <span className="text-rose-400" aria-hidden="true">*</span>
                    </label>
                    <span className="text-[11px] text-slate-500 font-mono">
                      {formData.task_name.length}/150
                    </span>
                  </div>
                  <input
                    id="field-task_name"
                    name="task_name"
                    type="text"
                    required
                    maxLength={150}
                    aria-invalid={inlineErrors.task_name ? 'true' : 'false'}
                    aria-describedby={inlineErrors.task_name ? 'err-task_name' : undefined}
                    placeholder="e.g. Enterprise Inbound Sales Specialist"
                    value={formData.task_name}
                    onChange={(e) => updateField('task_name', e.target.value)}
                    className={`w-full px-3.5 py-2.5 rounded-xl border text-sm transition-all focus:outline-none ${
                      inlineErrors.task_name
                        ? 'border-rose-500/60 bg-rose-950/20 text-white placeholder:text-rose-300 focus:border-rose-500'
                        : 'bg-[#0d1428] border-[#1e2a4a] text-white placeholder:text-slate-500 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40'
                    }`}
                  />
                  {inlineErrors.task_name && (
                    <p id="err-task_name" className="text-xs text-rose-400 mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      {inlineErrors.task_name}
                    </p>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="field-employer_name" className="text-xs font-semibold text-slate-300">
                      Client / Employer / Organization <span className="text-slate-500 font-normal">(Optional)</span>
                    </label>
                    <span className="text-[11px] text-slate-500 font-mono">
                      {formData.employer_name.length}/150
                    </span>
                  </div>
                  <input
                    id="field-employer_name"
                    name="employer_name"
                    type="text"
                    maxLength={150}
                    placeholder="e.g. VerifyMesh / Partner Organization"
                    value={formData.employer_name}
                    onChange={(e) => updateField('employer_name', e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a] text-white placeholder:text-slate-500 text-sm focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40 transition-all"
                  />
                </div>
              </div>

              {/* Category & Target Stakeholders */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="field-category_id" className="block text-xs font-semibold text-slate-300 mb-1">
                    Opportunity Category <span className="text-rose-400" aria-hidden="true">*</span>
                  </label>
                  <select
                    id="field-category_id"
                    name="category_id"
                    required
                    aria-invalid={inlineErrors.category_id ? 'true' : 'false'}
                    aria-describedby={inlineErrors.category_id ? 'err-category_id' : undefined}
                    value={formData.category_id}
                    onChange={(e) => updateField('category_id', e.target.value)}
                    className={`w-full px-3.5 py-2.5 rounded-xl border text-sm transition-all focus:outline-none ${
                      inlineErrors.category_id
                        ? 'border-rose-500/60 bg-rose-950/20 text-white focus:border-rose-500'
                        : 'bg-[#0d1428] border-[#1e2a4a] text-white focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40'
                    }`}
                  >
                    <option value="" className="bg-[#0d1428] text-slate-400">
                      Select Supported Category
                    </option>
                    {metadata.categories.map((cat) => (
                      <option
                        key={cat.category_id}
                        value={cat.category_id}
                        className="bg-[#0d1428] text-white"
                      >
                        {cat.category_name}
                      </option>
                    ))}
                  </select>
                  {inlineErrors.category_id && (
                    <p id="err-category_id" className="text-xs text-rose-400 mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      {inlineErrors.category_id}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="field-target_stakeholders" className="block text-xs font-semibold text-slate-300 mb-1">
                    Target Customers / Clients / Stakeholders <span className="text-slate-500 font-normal">(Optional)</span>
                  </label>
                  <input
                    id="field-target_stakeholders"
                    name="target_stakeholders"
                    type="text"
                    maxLength={255}
                    placeholder="e.g. Mid-market HR teams, B2B operations leaders"
                    value={formData.target_stakeholders}
                    onChange={(e) => updateField('target_stakeholders', e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a] text-white placeholder:text-slate-500 text-sm focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40 transition-all"
                  />
                </div>
              </div>

              {/* Role Purpose */}
              <div>
                <label htmlFor="field-role_purpose" className="block text-xs font-semibold text-slate-300 mb-1">
                  Role Purpose <span className="text-slate-500 font-normal">(Optional)</span>
                </label>
                <textarea
                  id="field-role_purpose"
                  name="role_purpose"
                  rows={2}
                  placeholder="Summarize why this role exists and how the agent contributes to operations..."
                  value={formData.role_purpose}
                  onChange={(e) => updateField('role_purpose', e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a] text-white placeholder:text-slate-500 text-sm focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40 transition-all"
                />
              </div>

              {/* Detailed Description */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="field-description" className="text-xs font-semibold text-slate-300">
                    Detailed Task Description <span className="text-rose-400" aria-hidden="true">*</span>
                  </label>
                  <span className="text-[11px] text-slate-500 font-mono">
                    {formData.description.length} chars (min 20 to publish)
                  </span>
                </div>
                <textarea
                  id="field-description"
                  name="description"
                  required
                  rows={4}
                  aria-invalid={inlineErrors.description ? 'true' : 'false'}
                  aria-describedby={inlineErrors.description ? 'err-description' : undefined}
                  placeholder="Explain the full operational context, scope, workflows, and expectations..."
                  value={formData.description}
                  onChange={(e) => updateField('description', e.target.value)}
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-sm transition-all focus:outline-none ${
                    inlineErrors.description
                      ? 'border-rose-500/60 bg-rose-950/20 text-white placeholder:text-rose-300 focus:border-rose-500'
                      : 'bg-[#0d1428] border-[#1e2a4a] text-white placeholder:text-slate-500 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40'
                  }`}
                />
                {inlineErrors.description && (
                  <p id="err-description" className="text-xs text-rose-400 mt-1 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    {inlineErrors.description}
                  </p>
                )}
              </div>

              {/* Intended Outcome */}
              <div>
                <label htmlFor="field-intended_outcome" className="block text-xs font-semibold text-slate-300 mb-1">
                  Intended Task Outcome <span className="text-slate-500 font-normal">(Optional)</span>
                </label>
                <textarea
                  id="field-intended_outcome"
                  name="intended_outcome"
                  rows={2}
                  placeholder="Describe the concrete business or service outcome expected upon successful delivery..."
                  value={formData.intended_outcome}
                  onChange={(e) => updateField('intended_outcome', e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a] text-white placeholder:text-slate-500 text-sm focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40 transition-all"
                />
              </div>
            </section>

            {/* ========================================================= */}
            {/* SECTION B: KEY RESPONSIBILITIES & EXPECTED DELIVERABLES */}
            {/* ========================================================= */}
            <section
              id="section-b"
              className="scroll-mt-32 bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 sm:p-7 shadow-xl space-y-6"
            >
              <div className="flex items-center gap-2.5 pb-4 border-b border-[#1b2542]">
                <div className="w-8 h-8 rounded-lg bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 flex items-center justify-center font-bold text-xs font-sora">
                  B
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-bold font-sora text-white">
                    Key Responsibilities &amp; Expected Deliverables
                  </h2>
                  <p className="text-xs text-slate-400">
                    Distinguish day-to-day activities from measurable outputs and qualitative deliverables.
                  </p>
                </div>
              </div>

              {/* Key Responsibilities Dynamic List */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="input-new-responsibility" className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                    <ListChecks className="w-4 h-4 text-cyan-400" aria-hidden="true" />
                    Key Responsibilities ({formData.responsibilities.length})
                  </label>
                  <span className="text-[11px] text-slate-500">
                    Add each operational activity individually
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="input-new-responsibility"
                    name="new_responsibility"
                    type="text"
                    maxLength={300}
                    placeholder="e.g. Conduct consultative discovery calls with qualified B2B leads"
                    value={newResponsibility}
                    onChange={(e) => setNewResponsibility(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        handleAddResponsibility();
                      }
                    }}
                    className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a] text-white placeholder:text-slate-500 text-sm focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40 transition-all"
                  />
                  <button
                    type="button"
                    onClick={handleAddResponsibility}
                    className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-[#151f38] hover:bg-[#1c294d] text-indigo-300 hover:text-white border border-[#2b3a67] transition-all flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    Add Responsibility
                  </button>
                </div>

                {formData.responsibilities.length > 0 ? (
                  <ul className="space-y-2">
                    {formData.responsibilities.map((resp, idx) => (
                      <li
                        key={`resp-${idx}`}
                        className="flex items-center gap-2 p-2 rounded-xl bg-[#0d1428] border border-[#1e2a4a]"
                      >
                        <span className="w-6 h-6 rounded-lg bg-[#151f38] text-cyan-300 text-[11px] font-bold flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <input
                          type="text"
                          aria-label={`Responsibility ${idx + 1}`}
                          maxLength={300}
                          value={resp}
                          onChange={(e) => handleUpdateResponsibility(idx, e.target.value)}
                          className="flex-1 bg-transparent text-sm text-white focus:outline-none px-1.5 py-1"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveResponsibility(idx)}
                          aria-label={`Remove responsibility ${idx + 1}`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-950/30 transition-colors cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="p-3.5 rounded-xl bg-[#0d1428]/70 border border-dashed border-[#1e2a4a] text-xs text-slate-400">
                    No responsibilities added yet. Add specific daily or recurring duties above.
                  </div>
                )}
              </div>

              {/* Expected Deliverables (Structured) */}
              <div className="pt-4 border-t border-[#1b2542] space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                      <Target className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                      Expected Deliverables &amp; Measurable Targets ({formData.deliverables_structured.length})
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Numerical target fields are optional — leave them blank for qualitative deliverables.
                    </p>
                  </div>
                  <button
                    type="button"
                    id="field-deliverables_structured"
                    onClick={handleAddDeliverable}
                    className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-950/50 hover:bg-emerald-900/60 text-emerald-300 border border-emerald-500/40 transition-all flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Deliverable
                  </button>
                </div>

                {inlineErrors.deliverables_structured && (
                  <p id="err-deliverables_structured" className="text-xs text-rose-400 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    {inlineErrors.deliverables_structured}
                  </p>
                )}

                {formData.deliverables_structured.length > 0 ? (
                  <div className="space-y-3">
                    {formData.deliverables_structured.map((deliv, idx) => (
                      <div
                        key={deliv.id}
                        className="p-4 rounded-xl bg-[#0d1428] border border-[#1e2a4a] space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-emerald-400 uppercase tracking-wider">
                            Deliverable #{idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveDeliverable(deliv.id)}
                            aria-label={`Remove deliverable ${idx + 1}`}
                            className="text-xs text-slate-400 hover:text-rose-400 flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-rose-950/30 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Remove
                          </button>
                        </div>

                        <div>
                          <label
                            htmlFor={`${deliv.id}-desc`}
                            className="block text-[11px] font-semibold text-slate-300 mb-1"
                          >
                            Deliverable Description <span className="text-rose-400" aria-hidden="true">*</span>
                          </label>
                          <input
                            id={`${deliv.id}-desc`}
                            type="text"
                            maxLength={400}
                            placeholder="e.g. Qualify inbound business leads and record discovery notes"
                            value={deliv.description}
                            onChange={(e) =>
                              handleUpdateDeliverable(deliv.id, 'description', e.target.value)
                            }
                            className="w-full px-3 py-2 rounded-xl bg-[#080d1a] border border-[#1b2542] text-white placeholder:text-slate-500 text-xs sm:text-sm focus:outline-none focus:border-indigo-500"
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <label
                              htmlFor={`${deliv.id}-qty`}
                              className="block text-[11px] font-medium text-slate-400 mb-1"
                            >
                              Target Quantity (Optional)
                            </label>
                            <input
                              id={`${deliv.id}-qty`}
                              type="number"
                              min="0"
                              step="any"
                              placeholder="e.g. 25"
                              value={deliv.target_quantity}
                              onChange={(e) =>
                                handleUpdateDeliverable(deliv.id, 'target_quantity', e.target.value)
                              }
                              className="w-full px-3 py-2 rounded-xl bg-[#080d1a] border border-[#1b2542] text-white placeholder:text-slate-500 text-xs focus:outline-none focus:border-indigo-500 font-mono"
                            />
                          </div>

                          <div>
                            <label
                              htmlFor={`${deliv.id}-unit`}
                              className="block text-[11px] font-medium text-slate-400 mb-1"
                            >
                              Measurement Unit (Optional)
                            </label>
                            <input
                              id={`${deliv.id}-unit`}
                              type="text"
                              maxLength={80}
                              placeholder="e.g. qualified leads, demos"
                              value={deliv.measurement_unit}
                              onChange={(e) =>
                                handleUpdateDeliverable(deliv.id, 'measurement_unit', e.target.value)
                              }
                              className="w-full px-3 py-2 rounded-xl bg-[#080d1a] border border-[#1b2542] text-white placeholder:text-slate-500 text-xs focus:outline-none focus:border-indigo-500"
                            />
                          </div>

                          <div>
                            <label
                              htmlFor={`${deliv.id}-period`}
                              className="block text-[11px] font-medium text-slate-400 mb-1"
                            >
                              Reporting Period / Frequency (Optional)
                            </label>
                            <input
                              id={`${deliv.id}-period`}
                              type="text"
                              maxLength={80}
                              placeholder="e.g. Weekly, Monthly"
                              value={deliv.reporting_period}
                              onChange={(e) =>
                                handleUpdateDeliverable(deliv.id, 'reporting_period', e.target.value)
                              }
                              className="w-full px-3 py-2 rounded-xl bg-[#080d1a] border border-[#1b2542] text-white placeholder:text-slate-500 text-xs focus:outline-none focus:border-indigo-500"
                            />
                          </div>
                        </div>

                        <div>
                          <label
                            htmlFor={`${deliv.id}-notes`}
                            className="block text-[11px] font-medium text-slate-400 mb-1"
                          >
                            Additional Explanation / Quality Standard (Optional)
                          </label>
                          <input
                            id={`${deliv.id}-notes`}
                            type="text"
                            maxLength={400}
                            placeholder="e.g. Must include verified CRM stage updates and call summary"
                            value={deliv.notes}
                            onChange={(e) =>
                              handleUpdateDeliverable(deliv.id, 'notes', e.target.value)
                            }
                            className="w-full px-3 py-2 rounded-xl bg-[#080d1a] border border-[#1b2542] text-white placeholder:text-slate-500 text-xs focus:outline-none focus:border-indigo-500"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-3.5 rounded-xl bg-[#0d1428]/70 border border-dashed border-[#1e2a4a] text-xs text-slate-400 flex items-center justify-between flex-wrap gap-2">
                    <span>
                      No structured deliverables added yet. Click &ldquo;Add Deliverable&rdquo; to define outputs and optional targets.
                    </span>
                  </div>
                )}

                {/* Legacy Deliverables Safeguard when editing older tasks */}
                {formData.legacy_deliverables.trim() !== '' &&
                  formData.deliverables_structured.length === 0 && (
                    <div className="p-4 rounded-xl bg-amber-950/20 border border-amber-500/35 space-y-2.5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <label
                            htmlFor="field-legacy_deliverables"
                            className="text-xs font-bold text-amber-300 flex items-center gap-1.5"
                          >
                            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                            Existing Deliverables Summary (Preserved)
                          </label>
                          <p className="text-[11px] text-amber-200/80 mt-0.5">
                            Loaded from this task&apos;s legacy record. Keep as-is, edit directly, or convert into structured deliverables above.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={handleConvertLegacyDeliverables}
                          className="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 transition-colors cursor-pointer shrink-0"
                        >
                          Convert lines into structured deliverables
                        </button>
                      </div>
                      <textarea
                        id="field-legacy_deliverables"
                        name="legacy_deliverables"
                        rows={3}
                        value={formData.legacy_deliverables}
                        onChange={(e) => updateField('legacy_deliverables', e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#080d1a] border border-amber-500/30 text-white text-xs sm:text-sm focus:outline-none focus:border-amber-400"
                      />
                    </div>
                  )}
              </div>
            </section>

            {/* ========================================================= */}
            {/* SECTION C: REQUIRED & PREFERRED SKILLS, TOOLS & RESOURCES */}
            {/* ========================================================= */}
            <section
              id="section-c"
              className="scroll-mt-32 bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 sm:p-7 shadow-xl space-y-6"
            >
              <div className="flex items-center gap-2.5 pb-4 border-b border-[#1b2542]">
                <div className="w-8 h-8 rounded-lg bg-violet-500/10 text-violet-400 border border-violet-500/20 flex items-center justify-center font-bold text-xs font-sora">
                  C
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-bold font-sora text-white">
                    Skills, Competencies &amp; Tools
                  </h2>
                  <p className="text-xs text-slate-400">
                    Specify task-level mandatory skills, preferred skills, and tools/resources the assigned agent will use.
                  </p>
                </div>
              </div>

              {/* Mandatory vs Preferred Skills Two-Column Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Mandatory Skills */}
                <div className="p-4 rounded-xl bg-[#0d1428] border border-[#1e2a4a] space-y-3">
                  <div className="flex items-center justify-between">
                    <label htmlFor="input-mandatory-skill" className="text-xs font-bold text-indigo-300 uppercase tracking-wider">
                      Mandatory Skills ({formData.mandatory_skills.length})
                    </label>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 font-semibold">
                      Required
                    </span>
                  </div>

                  <div className="flex gap-2">
                    <input
                      id="input-mandatory-skill"
                      name="new_mandatory_skill"
                      type="text"
                      maxLength={120}
                      placeholder="e.g. Consultative selling"
                      value={newMandatorySkill}
                      onChange={(e) => setNewMandatorySkill(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          addSkillToGroup('mandatory', newMandatorySkill);
                          setNewMandatorySkill('');
                        }
                      }}
                      className="flex-1 px-3 py-2 rounded-xl bg-[#080d1a] border border-[#1b2542] text-white placeholder:text-slate-500 text-xs focus:outline-none focus:border-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        addSkillToGroup('mandatory', newMandatorySkill);
                        setNewMandatorySkill('');
                      }}
                      className="px-3 py-2 rounded-xl text-xs font-semibold bg-indigo-600/25 hover:bg-indigo-600/40 text-indigo-200 border border-indigo-500/50 transition-all cursor-pointer flex items-center gap-1 shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add
                    </button>
                  </div>

                  {formData.mandatory_skills.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {formData.mandatory_skills.map((skill) => (
                        <div
                          key={`mand-${skill}`}
                          className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-indigo-950/60 text-indigo-200 border border-indigo-500/40 text-xs font-medium"
                        >
                          <span>{skill}</span>
                          <button
                            type="button"
                            onClick={() => addSkillToGroup('preferred', skill)}
                            title="Move to Preferred"
                            className="text-[10px] text-slate-400 hover:text-cyan-300 px-1 cursor-pointer"
                          >
                            &rarr; Pref
                          </button>
                          <button
                            type="button"
                            onClick={() => removeSkillFromGroup('mandatory', skill)}
                            aria-label={`Remove mandatory skill ${skill}`}
                            className="text-slate-400 hover:text-rose-400 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      No mandatory skills specified yet.
                    </p>
                  )}
                </div>

                {/* Preferred Skills */}
                <div className="p-4 rounded-xl bg-[#0d1428] border border-[#1e2a4a] space-y-3">
                  <div className="flex items-center justify-between">
                    <label htmlFor="input-preferred-skill" className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                      Preferred / Recommended ({formData.preferred_skills.length})
                    </label>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-600/40 font-semibold">
                      Optional
                    </span>
                  </div>

                  <div className="flex gap-2">
                    <input
                      id="input-preferred-skill"
                      name="new_preferred_skill"
                      type="text"
                      maxLength={120}
                      placeholder="e.g. CRM pipeline automation"
                      value={newPreferredSkill}
                      onChange={(e) => setNewPreferredSkill(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          addSkillToGroup('preferred', newPreferredSkill);
                          setNewPreferredSkill('');
                        }
                      }}
                      className="flex-1 px-3 py-2 rounded-xl bg-[#080d1a] border border-[#1b2542] text-white placeholder:text-slate-500 text-xs focus:outline-none focus:border-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        addSkillToGroup('preferred', newPreferredSkill);
                        setNewPreferredSkill('');
                      }}
                      className="px-3 py-2 rounded-xl text-xs font-semibold bg-[#151f38] hover:bg-[#1c294d] text-slate-200 border border-[#2b3a67] transition-all cursor-pointer flex items-center gap-1 shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add
                    </button>
                  </div>

                  {formData.preferred_skills.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {formData.preferred_skills.map((skill) => (
                        <div
                          key={`pref-${skill}`}
                          className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#151f38] text-slate-200 border border-[#2b3a67] text-xs font-medium"
                        >
                          <span>{skill}</span>
                          <button
                            type="button"
                            onClick={() => addSkillToGroup('mandatory', skill)}
                            title="Promote to Mandatory"
                            className="text-[10px] text-slate-400 hover:text-indigo-300 px-1 cursor-pointer"
                          >
                            &larr; Req
                          </button>
                          <button
                            type="button"
                            onClick={() => removeSkillFromGroup('preferred', skill)}
                            aria-label={`Remove preferred skill ${skill}`}
                            className="text-slate-400 hover:text-rose-400 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      No preferred skills specified yet.
                    </p>
                  )}
                </div>
              </div>

              {/* Quick-add suggestions from Skills Metadata */}
              {(metadata.skills || []).length > 0 && (
                <div className="p-3.5 rounded-xl bg-[#080d1a] border border-[#1b2542] space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-indigo-400" aria-hidden="true" />
                      Suggested Catalogue Skills {selectedCategory ? `(${selectedCategory.category_name})` : ''}
                    </span>
                    {formData.category_id && (
                      <button
                        type="button"
                        onClick={() => setShowAllSkillCategories((v) => !v)}
                        className="text-[11px] text-indigo-400 hover:text-indigo-300 underline cursor-pointer"
                      >
                        {showAllSkillCategories ? 'Filter to selected category' : 'Show all categories'}
                      </button>
                    )}
                  </div>
                  {suggestedSkills.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {suggestedSkills.slice(0, 14).map((sk) => (
                        <div
                          key={sk.skill_id}
                          className="inline-flex items-center rounded-lg bg-[#0d1428] border border-[#1e2a4a] text-[11px] text-slate-300 overflow-hidden"
                        >
                          <span className="px-2 py-1">{sk.skill_name}</span>
                          <button
                            type="button"
                            onClick={() => addSkillToGroup('mandatory', sk.skill_name)}
                            className="px-1.5 py-1 bg-indigo-600/20 hover:bg-indigo-600/40 text-indigo-300 border-l border-[#1e2a4a] font-semibold cursor-pointer"
                            title={`Add ${sk.skill_name} as Mandatory`}
                          >
                            +Req
                          </button>
                          <button
                            type="button"
                            onClick={() => addSkillToGroup('preferred', sk.skill_name)}
                            className="px-1.5 py-1 bg-[#151f38] hover:bg-[#1c294d] text-slate-300 border-l border-[#1e2a4a] font-semibold cursor-pointer"
                            title={`Add ${sk.skill_name} as Preferred`}
                          >
                            +Pref
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      All suggested skills in this view are already added above. You can still type custom skills.
                    </p>
                  )}
                </div>
              )}

              {/* Tools & Resources */}
              <div className="pt-4 border-t border-[#1b2542] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="input-new-tool" className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                    <Wrench className="w-4 h-4 text-amber-400" aria-hidden="true" />
                    Tools &amp; Resources ({formData.tools_and_resources.length}) <span className="text-slate-500 font-normal">(Optional)</span>
                  </label>
                  <span className="text-[11px] text-slate-500">
                    Only specified tools appear on the agent task page
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="input-new-tool"
                    name="new_tool"
                    type="text"
                    maxLength={150}
                    placeholder="e.g. CRM software, Video conferencing platform, Product demo deck"
                    value={newTool}
                    onChange={(e) => setNewTool(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        handleAddTool();
                      }
                    }}
                    className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a] text-white placeholder:text-slate-500 text-sm focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40 transition-all"
                  />
                  <button
                    type="button"
                    onClick={handleAddTool}
                    className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-[#151f38] hover:bg-[#1c294d] text-amber-300 hover:text-white border border-[#2b3a67] transition-all flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    Add Tool / Resource
                  </button>
                </div>

                {formData.tools_and_resources.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {formData.tools_and_resources.map((tool) => (
                      <div
                        key={`tool-${tool}`}
                        className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-950/35 text-amber-200 border border-amber-500/35 text-xs font-medium"
                      >
                        <Wrench className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                        <span>{tool}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveTool(tool)}
                          aria-label={`Remove tool ${tool}`}
                          className="text-slate-400 hover:text-rose-400 transition-colors cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500">
                    No tools or resources specified yet.
                  </p>
                )}
              </div>
            </section>

            {/* ========================================================= */}
            {/* SECTION D: WORK ARRANGEMENT, LOCATION & SCHEDULE */}
            {/* ========================================================= */}
            <section
              id="section-d"
              className="scroll-mt-32 bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 sm:p-7 shadow-xl space-y-5"
            >
              <div className="flex items-center gap-2.5 pb-4 border-b border-[#1b2542]">
                <div className="w-8 h-8 rounded-lg bg-sky-500/10 text-sky-400 border border-sky-500/20 flex items-center justify-center font-bold text-xs font-sora">
                  D
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-bold font-sora text-white">
                    Work Arrangement, Schedule &amp; Timeline
                  </h2>
                  <p className="text-xs text-slate-400">
                    Specify location mode, expected working schedule, engagement duration, start date, and conditions.
                  </p>
                </div>
              </div>

              {/* Work Arrangement + Location */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <fieldset>
                  <legend className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Work Arrangement <span className="text-rose-400" aria-hidden="true">*</span>
                  </legend>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { val: 'Remote', label: 'Remote', icon: Globe },
                      { val: 'Hybrid', label: 'Hybrid', icon: Building },
                      { val: 'On-site', label: 'On-site', icon: MapPin },
                    ].map(({ val, label, icon: Icon }) => {
                      const active = formData.work_arrangement === val;
                      return (
                        <button
                          key={val}
                          type="button"
                          aria-pressed={active}
                          onClick={() => updateField('work_arrangement', val)}
                          className={`flex flex-col items-center justify-center py-2.5 px-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                            active
                              ? 'bg-indigo-600/25 border-indigo-500/60 text-white shadow-xs'
                              : 'bg-[#0d1428] border-[#1e2a4a] text-slate-400 hover:text-slate-200 hover:border-[#2b3a67]'
                          }`}
                        >
                          <Icon className="w-4 h-4 mb-1" aria-hidden="true" />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                <div>
                  <label htmlFor="field-location" className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Location / Eligible Region{' '}
                    {formData.work_arrangement === 'Remote' ? (
                      <span className="text-slate-500 font-normal">(Optional for Remote)</span>
                    ) : (
                      <span className="text-rose-400" aria-hidden="true">*</span>
                    )}
                  </label>
                  <input
                    id="field-location"
                    name="location"
                    type="text"
                    required={formData.work_arrangement !== 'Remote'}
                    aria-invalid={inlineErrors.location ? 'true' : 'false'}
                    aria-describedby={inlineErrors.location ? 'err-location' : undefined}
                    placeholder="e.g. Nairobi, Kenya / East Africa Timezone"
                    value={formData.location}
                    onChange={(e) => updateField('location', e.target.value)}
                    className={`w-full px-3.5 py-2.5 rounded-xl border text-sm transition-all focus:outline-none ${
                      inlineErrors.location
                        ? 'border-rose-500/60 bg-rose-950/20 text-white placeholder:text-rose-300 focus:border-rose-500'
                        : 'bg-[#0d1428] border-[#1e2a4a] text-white placeholder:text-slate-500 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40'
                    }`}
                  />
                  {inlineErrors.location && (
                    <p id="err-location" className="text-xs text-rose-400 mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      {inlineErrors.location}
                    </p>
                  )}
                </div>
              </div>

              {/* Working Hours & Expected Duration */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="field-working_hours" className="block text-xs font-semibold text-slate-300 mb-1">
                    Working Hours / Schedule <span className="text-slate-500 font-normal">(Optional)</span>
                  </label>
                  <input
                    id="field-working_hours"
                    name="working_hours"
                    type="text"
                    maxLength={150}
                    placeholder="e.g. Mon–Fri, 9:00 AM – 5:00 PM EAT"
                    value={formData.working_hours}
                    onChange={(e) => updateField('working_hours', e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a] text-white placeholder:text-slate-500 text-sm focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40 transition-all"
                  />
                </div>

                <div>
                  <label htmlFor="field-expected_duration" className="block text-xs font-semibold text-slate-300 mb-1">
                    Expected Duration <span className="text-slate-500 font-normal">(Optional)</span>
                  </label>
                  <input
                    id="field-expected_duration"
                    name="expected_duration"
                    type="text"
                    maxLength={100}
                    placeholder="e.g. 3 months, 6 months, Ongoing"
                    value={formData.expected_duration}
                    onChange={(e) => updateField('expected_duration', e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a] text-white placeholder:text-slate-500 text-sm focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40 transition-all"
                  />
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {DURATION_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => updateField('expected_duration', preset)}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold border transition-all cursor-pointer ${
                          formData.expected_duration === preset
                            ? 'bg-indigo-600/25 text-indigo-300 border-indigo-500/50'
                            : 'bg-[#080d1a] text-slate-400 border-[#1b2542] hover:text-slate-200'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Start Date & Application Deadline */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="field-start_date" className="block text-xs font-semibold text-slate-300 mb-1">
                    Target Start Date <span className="text-slate-500 font-normal">(Optional)</span>
                  </label>
                  <div className="relative">
                    <input
                      id="field-start_date"
                      name="start_date"
                      type="date"
                      value={formData.start_date}
                      onChange={(e) => updateField('start_date', e.target.value)}
                      className="w-full pl-9 pr-3.5 py-2.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a] text-white text-sm focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40 transition-all"
                    />
                    <CalendarClock className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  </div>
                  {formData.start_date && (
                    <p className="text-[11px] text-sky-400 mt-1">
                      Starts:{' '}
                      {new Date(`${formData.start_date}T00:00:00`).toLocaleDateString('en-GB', {
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric',
                      })}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="field-application_deadline" className="block text-xs font-semibold text-slate-300 mb-1">
                    Application Deadline <span className="text-rose-400" aria-hidden="true">*</span>
                  </label>
                  <div className="relative">
                    <input
                      id="field-application_deadline"
                      name="application_deadline"
                      type="date"
                      required
                      aria-invalid={inlineErrors.application_deadline ? 'true' : 'false'}
                      aria-describedby={
                        inlineErrors.application_deadline ? 'err-application_deadline' : undefined
                      }
                      value={formData.application_deadline}
                      onChange={(e) => updateField('application_deadline', e.target.value)}
                      className={`w-full pl-9 pr-3.5 py-2.5 rounded-xl border text-sm transition-all focus:outline-none ${
                        inlineErrors.application_deadline
                          ? 'border-rose-500/60 bg-rose-950/20 text-white focus:border-rose-500'
                          : 'bg-[#0d1428] border-[#1e2a4a] text-white focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40'
                      }`}
                    />
                    <Calendar className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  </div>
                  {formData.application_deadline && !inlineErrors.application_deadline && (
                    <p className="text-[11px] text-emerald-400 mt-1">
                      Selected:{' '}
                      {new Date(`${formData.application_deadline}T00:00:00`).toLocaleDateString('en-GB', {
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric',
                      })}
                    </p>
                  )}
                  {inlineErrors.application_deadline ? (
                    <p id="err-application_deadline" className="text-xs text-rose-400 mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      {inlineErrors.application_deadline}
                    </p>
                  ) : (
                    <div className="flex items-center gap-1.5 mt-1">
                      <button
                        type="button"
                        onClick={() => setDeadlinePreset(14)}
                        className="text-[10px] text-indigo-400 hover:text-indigo-300 underline cursor-pointer"
                      >
                        +14 days
                      </button>
                      <span className="text-[10px] text-slate-600">&bull;</span>
                      <button
                        type="button"
                        onClick={() => setDeadlinePreset(30)}
                        className="text-[10px] text-indigo-400 hover:text-indigo-300 underline cursor-pointer"
                      >
                        +30 days
                      </button>
                      <span className="text-[10px] text-slate-600">&bull;</span>
                      <button
                        type="button"
                        onClick={() => setDeadlinePreset(60)}
                        className="text-[10px] text-indigo-400 hover:text-indigo-300 underline cursor-pointer"
                      >
                        +60 days
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Additional Work Conditions */}
              <div>
                <label htmlFor="field-work_conditions" className="block text-xs font-semibold text-slate-300 mb-1">
                  Additional Work Conditions <span className="text-slate-500 font-normal">(Optional)</span>
                </label>
                <textarea
                  id="field-work_conditions"
                  name="work_conditions"
                  rows={2}
                  placeholder="e.g. Stable internet connection required, NDA signature prior to onboarding..."
                  value={formData.work_conditions}
                  onChange={(e) => updateField('work_conditions', e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a] text-white placeholder:text-slate-500 text-sm focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40 transition-all"
                />
              </div>
            </section>

            {/* ========================================================= */}
            {/* SECTION E: COMPENSATION, PAYMENT TERMS & POSITIONS */}
            {/* ========================================================= */}
            <section
              id="section-e"
              className="scroll-mt-32 bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 sm:p-7 shadow-xl space-y-5"
            >
              <div className="flex items-center gap-2.5 pb-4 border-b border-[#1b2542]">
                <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex items-center justify-center font-bold text-xs font-sora">
                  E
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-bold font-sora text-white">
                    Compensation, Payment Terms &amp; Availability
                  </h2>
                  <p className="text-xs text-slate-400">
                    Define compensation structure, currency, payment cadence/terms, and open agent positions.
                  </p>
                </div>
              </div>

              {/* Payment Type Selector (All 4 Stage-1 Supported Types) */}
              <fieldset>
                <legend className="block text-xs font-semibold text-slate-300 mb-2">
                  Compensation Type <span className="text-rose-400" aria-hidden="true">*</span>
                </legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    {
                      val: 'Hourly',
                      title: 'Hourly Rate',
                      desc: 'Per verified logged hour',
                      icon: Clock,
                    },
                    {
                      val: 'Fixed Budget',
                      title: 'Fixed Budget',
                      desc: 'Total engagement allocation',
                      icon: DollarSign,
                    },
                    {
                      val: 'Daily',
                      title: 'Daily Rate',
                      desc: 'Fixed rate per active day',
                      icon: Calendar,
                    },
                    {
                      val: 'Task-Based',
                      title: 'Task-Based',
                      desc: 'Per completed unit / task',
                      icon: Layers,
                    },
                  ].map(({ val, title, desc, icon: Icon }) => {
                    const active = formData.payment_type === val;
                    return (
                      <button
                        key={val}
                        type="button"
                        aria-pressed={active}
                        onClick={() => updateField('payment_type', val)}
                        className={`flex items-center gap-3 p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                          active
                            ? 'bg-indigo-600/20 text-white border-indigo-500/60 shadow-sm'
                            : 'bg-[#0d1428] text-slate-400 border-[#1e2a4a] hover:border-[#2b3a67] hover:text-slate-200'
                        }`}
                      >
                        <div
                          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                            active ? 'bg-indigo-500/25 text-indigo-400' : 'bg-[#151f38] text-slate-400'
                          }`}
                        >
                          <Icon className="w-4 h-4" aria-hidden="true" />
                        </div>
                        <div>
                          <p className="text-xs font-bold text-white">{title}</p>
                          <p className="text-[11px] text-slate-400">{desc}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {/* Currency & Dynamic Compensation Inputs */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="field-currency" className="block text-xs font-semibold text-slate-300 mb-1">
                    Currency <span className="text-rose-400" aria-hidden="true">*</span>
                  </label>
                  <select
                    id="field-currency"
                    name="currency"
                    value={formData.currency}
                    onChange={(e) => updateField('currency', e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a] text-white focus:outline-none focus:border-indigo-500 text-sm font-semibold transition-all"
                  >
                    {currencyOptions.map((c) => (
                      <option key={c.code} value={c.code} className="bg-[#0d1428] text-white">
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                {formData.payment_type === 'Hourly' && (
                  <>
                    <div>
                      <label htmlFor="field-hourly_rate_min" className="block text-xs font-semibold text-slate-300 mb-1">
                        Minimum Hourly Rate ({formData.currency}) <span className="text-rose-400" aria-hidden="true">*</span>
                      </label>
                      <input
                        id="field-hourly_rate_min"
                        name="hourly_rate_min"
                        type="number"
                        min="0"
                        step="any"
                        aria-invalid={inlineErrors.hourly_rate_min ? 'true' : 'false'}
                        aria-describedby={inlineErrors.hourly_rate_min ? 'err-hourly_rate_min' : undefined}
                        placeholder="e.g. 2500"
                        value={formData.hourly_rate_min}
                        onChange={(e) => updateField('hourly_rate_min', e.target.value)}
                        className={`w-full px-3.5 py-2.5 rounded-xl border text-sm transition-all focus:outline-none ${
                          inlineErrors.hourly_rate_min
                            ? 'border-rose-500/60 bg-rose-950/20 text-white placeholder:text-rose-300 focus:border-rose-500'
                            : 'bg-[#0d1428] border-[#1e2a4a] text-white placeholder:text-slate-500 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40'
                        }`}
                      />
                      {inlineErrors.hourly_rate_min && (
                        <p id="err-hourly_rate_min" className="text-xs text-rose-400 mt-1 flex items-center gap-1">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          {inlineErrors.hourly_rate_min}
                        </p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="field-hourly_rate_max" className="block text-xs font-semibold text-slate-300 mb-1">
                        Maximum Hourly Rate ({formData.currency}) <span className="text-slate-500 font-normal">(Optional)</span>
                      </label>
                      <input
                        id="field-hourly_rate_max"
                        name="hourly_rate_max"
                        type="number"
                        min="0"
                        step="any"
                        aria-invalid={inlineErrors.hourly_rate_max ? 'true' : 'false'}
                        aria-describedby={inlineErrors.hourly_rate_max ? 'err-hourly_rate_max' : undefined}
                        placeholder="e.g. 4500"
                        value={formData.hourly_rate_max}
                        onChange={(e) => updateField('hourly_rate_max', e.target.value)}
                        className={`w-full px-3.5 py-2.5 rounded-xl border text-sm transition-all focus:outline-none ${
                          inlineErrors.hourly_rate_max
                            ? 'border-rose-500/60 bg-rose-950/20 text-white placeholder:text-rose-300 focus:border-rose-500'
                            : 'bg-[#0d1428] border-[#1e2a4a] text-white placeholder:text-slate-500 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40'
                        }`}
                      />
                      {inlineErrors.hourly_rate_max && (
                        <p id="err-hourly_rate_max" className="text-xs text-rose-400 mt-1 flex items-center gap-1">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          {inlineErrors.hourly_rate_max}
                        </p>
                      )}
                    </div>
                  </>
                )}

                {formData.payment_type === 'Fixed Budget' && (
                  <div className="sm:col-span-2">
                    <label htmlFor="field-fixed_budget" className="block text-xs font-semibold text-slate-300 mb-1">
                      Total Fixed Budget ({formData.currency}) <span className="text-rose-400" aria-hidden="true">*</span>
                    </label>
                    <input
                      id="field-fixed_budget"
                      name="fixed_budget"
                      type="number"
                      min="0"
                      step="any"
                      aria-invalid={inlineErrors.fixed_budget ? 'true' : 'false'}
                      aria-describedby={inlineErrors.fixed_budget ? 'err-fixed_budget' : undefined}
                      placeholder="e.g. 120000"
                      value={formData.fixed_budget}
                      onChange={(e) => updateField('fixed_budget', e.target.value)}
                      className={`w-full px-3.5 py-2.5 rounded-xl border text-sm transition-all focus:outline-none ${
                        inlineErrors.fixed_budget
                          ? 'border-rose-500/60 bg-rose-950/20 text-white placeholder:text-rose-300 focus:border-rose-500'
                          : 'bg-[#0d1428] border-[#1e2a4a] text-white placeholder:text-slate-500 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40'
                      }`}
                    />
                    {inlineErrors.fixed_budget && (
                      <p id="err-fixed_budget" className="text-xs text-rose-400 mt-1 flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        {inlineErrors.fixed_budget}
                      </p>
                    )}
                  </div>
                )}

                {(formData.payment_type === 'Daily' || formData.payment_type === 'Task-Based') && (
                  <div className="sm:col-span-2">
                    <label htmlFor="field-compensation_amount" className="block text-xs font-semibold text-slate-300 mb-1">
                      {formData.payment_type === 'Daily'
                        ? `Daily Rate (${formData.currency})`
                        : `Per-Task Compensation (${formData.currency})`}{' '}
                      <span className="text-rose-400" aria-hidden="true">*</span>
                    </label>
                    <input
                      id="field-compensation_amount"
                      name="compensation_amount"
                      type="number"
                      min="0"
                      step="any"
                      aria-invalid={inlineErrors.compensation_amount ? 'true' : 'false'}
                      aria-describedby={inlineErrors.compensation_amount ? 'err-compensation_amount' : undefined}
                      placeholder={formData.payment_type === 'Daily' ? 'e.g. 4500' : 'e.g. 1500'}
                      value={formData.compensation_amount}
                      onChange={(e) => updateField('compensation_amount', e.target.value)}
                      className={`w-full px-3.5 py-2.5 rounded-xl border text-sm transition-all focus:outline-none ${
                        inlineErrors.compensation_amount
                          ? 'border-rose-500/60 bg-rose-950/20 text-white placeholder:text-rose-300 focus:border-rose-500'
                          : 'bg-[#0d1428] border-[#1e2a4a] text-white placeholder:text-slate-500 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40'
                      }`}
                    />
                    {inlineErrors.compensation_amount && (
                      <p id="err-compensation_amount" className="text-xs text-rose-400 mt-1 flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        {inlineErrors.compensation_amount}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Payment Frequency, Payment Terms & Available Positions */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-[#1b2542]">
                <div>
                  <label htmlFor="field-payment_frequency" className="block text-xs font-semibold text-slate-300 mb-1">
                    Payment Frequency <span className="text-slate-500 font-normal">(Optional)</span>
                  </label>
                  <input
                    id="field-payment_frequency"
                    name="payment_frequency"
                    type="text"
                    maxLength={100}
                    placeholder="e.g. Bi-weekly, Monthly"
                    value={formData.payment_frequency}
                    onChange={(e) => updateField('payment_frequency', e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a] text-white placeholder:text-slate-500 text-sm focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40 transition-all"
                  />
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {PAYMENT_FREQUENCY_PRESETS.map((freq) => (
                      <button
                        key={freq}
                        type="button"
                        onClick={() => updateField('payment_frequency', freq)}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold border transition-all cursor-pointer ${
                          formData.payment_frequency === freq
                            ? 'bg-emerald-950/60 text-emerald-300 border-emerald-500/50'
                            : 'bg-[#080d1a] text-slate-400 border-[#1b2542] hover:text-slate-200'
                        }`}
                      >
                        {freq}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label htmlFor="field-payment_terms" className="block text-xs font-semibold text-slate-300 mb-1">
                    Payment Terms <span className="text-slate-500 font-normal">(Optional)</span>
                  </label>
                  <input
                    id="field-payment_terms"
                    name="payment_terms"
                    type="text"
                    maxLength={255}
                    placeholder="e.g. Net 14 days after deliverable verification"
                    value={formData.payment_terms}
                    onChange={(e) => updateField('payment_terms', e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a] text-white placeholder:text-slate-500 text-sm focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40 transition-all"
                  />
                </div>

                <div>
                  <label htmlFor="field-positions_count" className="block text-xs font-semibold text-slate-300 mb-1">
                    Available Positions <span className="text-rose-400" aria-hidden="true">*</span>
                  </label>
                  <div className="relative">
                    <input
                      id="field-positions_count"
                      name="positions_count"
                      type="number"
                      min={Math.max(1, assignedCount)}
                      step="1"
                      required
                      aria-invalid={inlineErrors.positions_count ? 'true' : 'false'}
                      aria-describedby={inlineErrors.positions_count ? 'err-positions_count' : undefined}
                      value={formData.positions_count}
                      onChange={(e) => {
                        const raw = e.target.value;
                        updateField('positions_count', raw === '' ? '' : raw);
                      }}
                      className={`w-full pl-9 pr-3.5 py-2.5 rounded-xl border text-sm transition-all focus:outline-none ${
                        inlineErrors.positions_count
                          ? 'border-rose-500/60 bg-rose-950/20 text-white focus:border-rose-500'
                          : 'bg-[#0d1428] border-[#1e2a4a] text-white focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40'
                      }`}
                    />
                    <Users className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  </div>
                  {inlineErrors.positions_count ? (
                    <p id="err-positions_count" className="text-xs text-rose-400 mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      {inlineErrors.positions_count}
                    </p>
                  ) : (
                    <p className="text-[11px] text-slate-500 mt-1">
                      {assignedCount > 0
                        ? `${assignedCount} agent(s) currently assigned to this task.`
                        : 'Total agent slots for this task.'}
                    </p>
                  )}
                </div>
              </div>
            </section>

            {/* ========================================================= */}
            {/* SECTION F: QUALIFICATION, ELIGIBILITY & ASSESSMENTS */}
            {/* ========================================================= */}
            <section
              id="section-f"
              className="scroll-mt-32 bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 sm:p-7 shadow-xl space-y-6"
            >
              <div className="flex items-center gap-2.5 pb-4 border-b border-[#1b2542]">
                <div className="w-8 h-8 rounded-lg bg-purple-500/10 text-purple-400 border border-purple-500/20 flex items-center justify-center font-bold text-xs font-sora">
                  F
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-bold font-sora text-white">
                    Qualification, Eligibility &amp; Assessments
                  </h2>
                  <p className="text-xs text-slate-400">
                    Configure verified work experience, mandatory certifications, and task-specific assessment topics with thresholds.
                  </p>
                </div>
              </div>

              {/* 1. Minimum Verified Work Experience */}
              <div>
                <label htmlFor="field-minimum_experience_months" className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Minimum Verified Work Experience
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="relative">
                    <input
                      id="field-minimum_experience_months"
                      name="minimum_experience_months"
                      type="number"
                      min="0"
                      step="1"
                      value={formData.minimum_experience_months}
                      onChange={(e) =>
                        updateField(
                          'minimum_experience_months',
                          Math.max(0, parseInt(e.target.value, 10) || 0)
                        )
                      }
                      className="w-36 px-3.5 py-2.5 rounded-xl bg-[#0d1428] border border-[#1e2a4a] text-white text-sm focus:outline-none focus:border-indigo-500 transition-all font-mono"
                    />
                    <span className="text-xs text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                      months
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    {[
                      { m: 0, label: 'No minimum' },
                      { m: 6, label: '6 months' },
                      { m: 12, label: '12 months' },
                      { m: 18, label: '18 months' },
                      { m: 24, label: '24 months' },
                    ].map(({ m, label }) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => updateField('minimum_experience_months', m)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                          formData.minimum_experience_months === m
                            ? 'bg-indigo-600/25 text-indigo-300 border-indigo-500/60 shadow-xs'
                            : 'bg-[#0d1428] text-slate-400 border-[#1e2a4a] hover:border-[#2b3a67] hover:text-slate-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 mt-1.5">
                  The deterministic eligibility engine counts verified work experience only; pending or rejected entries do not qualify.
                </p>
              </div>

              {/* 2. Required Certifications (Searchable Multi-select) */}
              <div className="pt-4 border-t border-[#1b2542] space-y-3">
                <div className="flex items-center justify-between">
                  <label htmlFor="input-cert-search" className="text-xs font-semibold text-slate-300">
                    Required Certifications (Accreditation Catalogue)
                  </label>
                  {formData.required_certification_ids.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearCertifications}
                      className="text-[11px] text-rose-400 hover:text-rose-300 transition-colors cursor-pointer"
                    >
                      Clear all certifications (Open)
                    </button>
                  )}
                </div>

                {selectedCerts.length > 0 ? (
                  <div className="space-y-2">
                    <p className="text-[11px] text-slate-400 font-medium">
                      Mandatory Credentials ({selectedCerts.length} selected — must be active &amp; verified):
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {selectedCerts.map((cert) => (
                        <div
                          key={cert.certification_id}
                          className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-950/40 text-emerald-300 border border-emerald-500/40 text-xs font-semibold"
                        >
                          <Award className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                          <span>{cert.certification_name}</span>
                          <button
                            type="button"
                            onClick={() => handleToggleCertification(cert.certification_id)}
                            aria-label={`Remove certification ${cert.certification_name}`}
                            className="text-slate-400 hover:text-rose-400 transition-colors cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-[#0d1428] border border-dashed border-[#1e2a4a] text-slate-400 text-xs flex items-center justify-between">
                    <span>No mandatory certifications required (Open to all verified agents).</span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                      Open Gating
                    </span>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="relative">
                    <input
                      id="input-cert-search"
                      type="text"
                      placeholder="Search certification catalogue by name or description..."
                      value={certSearch}
                      onChange={(e) => setCertSearch(e.target.value)}
                      className="w-full pl-9 pr-3.5 py-2 rounded-xl bg-[#0d1428] border border-[#1e2a4a] text-white text-xs focus:outline-none focus:border-indigo-500 transition-all placeholder:text-slate-500"
                    />
                    <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  </div>

                  <div className="max-h-48 overflow-y-auto space-y-1.5 p-2 rounded-xl bg-[#080d1a] border border-[#1b2542]">
                    {filteredCerts.map((cert) => {
                      const isSelected = formData.required_certification_ids.includes(
                        String(cert.certification_id)
                      );
                      return (
                        <button
                          key={cert.certification_id}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => handleToggleCertification(cert.certification_id)}
                          className={`w-full text-left p-2.5 rounded-xl border text-xs transition-all flex items-center justify-between cursor-pointer ${
                            isSelected
                              ? 'bg-emerald-950/30 border-emerald-500/60 text-white'
                              : 'bg-[#0d1428] border-[#1e2a4a] text-slate-300 hover:border-[#2b3a67]'
                          }`}
                        >
                          <div className="flex items-start gap-2.5">
                            <div
                              className={`w-4 h-4 rounded mt-0.5 flex items-center justify-center border transition-all ${
                                isSelected
                                  ? 'bg-emerald-500 border-emerald-400 text-black'
                                  : 'border-slate-600 bg-transparent'
                              }`}
                            >
                              {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                            </div>
                            <div>
                              <p className="font-bold text-white leading-tight">
                                {cert.certification_name}
                              </p>
                              {cert.description && (
                                <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-1">
                                  {cert.description}
                                </p>
                              )}
                            </div>
                          </div>
                          {cert.validity_period_months && (
                            <span className="text-[10px] text-slate-400 font-medium shrink-0 ml-2">
                              {cert.validity_period_months}m validity
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 3. Assessment Topics & Per-Topic Passing Thresholds */}
              <div className="pt-4 border-t border-[#1b2542] space-y-4">
                <fieldset>
                  <legend className="block text-xs font-semibold text-slate-300 mb-2">
                    Require Task-Specific Competency Assessment? <span className="text-rose-400" aria-hidden="true">*</span>
                  </legend>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      aria-pressed={!formData.exam_required}
                      onClick={() => updateField('exam_required', false)}
                      className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                        !formData.exam_required
                          ? 'bg-indigo-600/20 border-indigo-500/60 text-white shadow-xs'
                          : 'bg-[#0d1428] border-[#1e2a4a] text-slate-400 hover:border-[#2b3a67]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-white">No Assessment Required</span>
                        {!formData.exam_required && <Check className="w-4 h-4 text-indigo-400" />}
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1">
                        Eligibility depends only on verified experience and selected certifications.
                      </p>
                    </button>

                    <button
                      type="button"
                      aria-pressed={formData.exam_required}
                      onClick={() => updateField('exam_required', true)}
                      className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                        formData.exam_required
                          ? 'bg-purple-600/20 border-purple-500/60 text-white shadow-xs'
                          : 'bg-[#0d1428] border-[#1e2a4a] text-slate-400 hover:border-[#2b3a67]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-white">Yes — Require Topic Assessments</span>
                        {formData.exam_required && <Check className="w-4 h-4 text-purple-400" />}
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1">
                        Agents must pass designated assessment topics and meet configured score thresholds.
                      </p>
                    </button>
                  </div>
                </fieldset>

                {formData.exam_required && (
                  <div className="space-y-3 pt-2">
                    <div className="flex items-center justify-between">
                      <span id="field-required_topic_ids" tabIndex={-1} className="text-xs font-semibold text-slate-300">
                        Assessment Topics &amp; Passing Thresholds <span className="text-rose-400" aria-hidden="true">*</span>
                      </span>
                      <span className="text-[11px] text-purple-400 font-medium">
                        {selectedTopics.length} topic(s) selected
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {availableTopics.map((topic) => {
                        const idStr = String(topic.topic_id);
                        const cfg = formData.required_topics_map[idStr];
                        const isSelected = Boolean(cfg);
                        const defaultScore = topic.passing_score || 70;

                        return (
                          <div
                            key={topic.topic_id}
                            className={`p-3.5 rounded-xl border text-left transition-all flex flex-col justify-between ${
                              isSelected
                                ? 'bg-purple-950/30 border-purple-500/60 text-white shadow-xs'
                                : 'bg-[#0d1428] border-[#1e2a4a] text-slate-300 hover:border-[#2b3a67]'
                            }`}
                          >
                            <button
                              type="button"
                              aria-pressed={isSelected}
                              onClick={() => handleToggleTopic(topic)}
                              className="w-full text-left cursor-pointer focus:outline-none"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="text-xs font-bold text-white leading-tight">
                                  {topic.topic_name}
                                </span>
                                <div
                                  className={`w-4 h-4 rounded shrink-0 flex items-center justify-center border transition-all ${
                                    isSelected
                                      ? 'bg-purple-500 border-purple-400 text-black'
                                      : 'border-slate-600 bg-transparent'
                                  }`}
                                >
                                  {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                                </div>
                              </div>

                              {topic.description && (
                                <p className="text-[11px] text-slate-400 mt-1 line-clamp-2 leading-relaxed">
                                  {topic.description}
                                </p>
                              )}
                            </button>

                            {isSelected ? (
                              <div className="mt-3 pt-3 border-t border-purple-500/30 grid grid-cols-2 gap-2.5 items-end">
                                <div>
                                  <label
                                    htmlFor={`topic-pass-${topic.topic_id}`}
                                    className="block text-[10px] font-semibold text-purple-200 mb-1"
                                  >
                                    Passing Threshold (%)
                                  </label>
                                  <input
                                    id={`topic-pass-${topic.topic_id}`}
                                    type="number"
                                    min="1"
                                    max="100"
                                    step="1"
                                    placeholder={String(defaultScore)}
                                    value={cfg.passing_score}
                                    onChange={(e) =>
                                      handleUpdateTopicConfig(topic.topic_id, {
                                        passing_score: e.target.value,
                                      })
                                    }
                                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#080d1a] border border-purple-500/40 text-white text-xs font-mono focus:outline-none focus:border-purple-400"
                                  />
                                </div>

                                <div>
                                  <span className="block text-[10px] font-semibold text-purple-200 mb-1">
                                    Requirement Type
                                  </span>
                                  <div className="grid grid-cols-2 gap-1">
                                    <button
                                      type="button"
                                      aria-pressed={cfg.is_mandatory !== false}
                                      onClick={() =>
                                        handleUpdateTopicConfig(topic.topic_id, {
                                          is_mandatory: true,
                                        })
                                      }
                                      className={`px-2 py-1.5 rounded-lg text-[10px] font-semibold border cursor-pointer transition-all ${
                                        cfg.is_mandatory !== false
                                          ? 'bg-purple-500/30 text-white border-purple-400/70'
                                          : 'bg-[#080d1a] text-slate-400 border-[#1b2542]'
                                      }`}
                                    >
                                      Mandatory
                                    </button>
                                    <button
                                      type="button"
                                      aria-pressed={cfg.is_mandatory === false}
                                      onClick={() =>
                                        handleUpdateTopicConfig(topic.topic_id, {
                                          is_mandatory: false,
                                        })
                                      }
                                      className={`px-2 py-1.5 rounded-lg text-[10px] font-semibold border cursor-pointer transition-all ${
                                        cfg.is_mandatory === false
                                          ? 'bg-slate-700/60 text-white border-slate-400/60'
                                          : 'bg-[#080d1a] text-slate-400 border-[#1b2542]'
                                      }`}
                                    >
                                      Optional
                                    </button>
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <div className="mt-3 pt-2 border-t border-[#1e2a4a] flex items-center justify-between text-[10px] text-slate-400">
                                <span>Default Pass Mark: {defaultScore}%</span>
                                <span>~{topic.estimated_minutes || 10} mins</span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {inlineErrors.required_topic_ids && (
                      <p id="err-required_topic_ids" className="text-xs text-rose-400 flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        {inlineErrors.required_topic_ids}
                      </p>
                    )}
                    {inlineErrors.topic_passing_scores && (
                      <p id="err-topic_passing_scores" className="text-xs text-rose-400 flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        {inlineErrors.topic_passing_scores}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* 4. Dynamic Eligibility Rule Summary */}
              <div className="pt-2 border-t border-[#1b2542]">
                <div className="p-4 rounded-xl bg-[#0d1428] border border-[#1e2a4a] space-y-2.5">
                  <div className="flex items-center gap-2 text-indigo-400 font-bold text-xs uppercase tracking-wider">
                    <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    <span>Deterministic Eligibility Rule Summary</span>
                  </div>

                  <ul className="text-xs text-slate-300 space-y-1.5 list-disc pl-4">
                    <li>
                      <strong>Work Experience:</strong>{' '}
                      {formData.minimum_experience_months > 0
                        ? `Minimum ${formData.minimum_experience_months} months of verified employment tenure required.`
                        : 'No minimum experience requirement (Open).'}
                    </li>
                    <li>
                      <strong>Accreditation:</strong>{' '}
                      {selectedCerts.length > 0
                        ? `${selectedCerts.length} mandatory certification(s) required (${selectedCerts
                            .map((c) => c.certification_name)
                            .join(', ')}). All must be verified and active.`
                        : 'No mandatory certifications required.'}
                    </li>
                    <li>
                      <strong>Competency Assessments:</strong>{' '}
                      {formData.exam_required
                        ? selectedTopics.length > 0
                          ? selectedTopics
                              .map(
                                (t) =>
                                  `${t.topic_name} (>=${t.configured_passing_score}%, ${
                                    t.is_mandatory ? 'Mandatory' : 'Recommended'
                                  })`
                              )
                              .join('; ')
                          : 'Assessment enabled — select at least one topic above.'
                        : 'No prerequisite assessment required.'}
                    </li>
                  </ul>

                  <div className="pt-2 border-t border-[#1e2a4a] text-[11px] text-slate-400">
                    The deterministic eligibility engine evaluates all mandatory requirements strictly
                    server-side before permitting task applications.
                  </div>
                </div>
              </div>
            </section>

            {/* ========================================================= */}
            {/* STICKY ACTION BAR */}
            {/* ========================================================= */}
            <div className="sticky bottom-4 z-20 bg-[#080d1a]/95 backdrop-blur-md rounded-2xl border border-[#1b2542] p-4 sm:p-5 shadow-2xl flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
                <button
                  type="button"
                  onClick={handleCancelClick}
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:text-white hover:bg-[#151f38] border border-[#1e2a4a] transition-all cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => setIsPreviewOpen(true)}
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:text-white hover:bg-[#151f38] border border-[#1e2a4a] transition-all cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Eye className="w-3.5 h-3.5 text-indigo-400" />
                  Preview Spec
                </button>
                {isEditMode && (
                  <button
                    type="button"
                    onClick={() => setIsDeleteModalOpen(true)}
                    disabled={isSubmitting || isDeleting || assignedCount > 0}
                    title={
                      assignedCount > 0
                        ? 'Tasks with assigned agents cannot be deleted.'
                        : 'Delete Task'
                    }
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-rose-400 hover:text-rose-300 bg-rose-950/40 hover:bg-rose-900/60 border border-rose-500/40 transition-all cursor-pointer flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                    Delete Task
                  </button>
                )}
              </div>

              <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
                <button
                  type="button"
                  onClick={() => handleSubmit('DRAFT')}
                  disabled={isSubmitting}
                  className="px-5 py-2.5 rounded-xl text-xs font-semibold text-slate-200 hover:text-white bg-[#151f38] hover:bg-[#1c294d] border border-[#2b3a67] transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50 flex-1 sm:flex-initial"
                >
                  <Save className="w-4 h-4 text-slate-400" />
                  {isSubmitting && submittingTarget === 'DRAFT' ? 'Saving Draft...' : 'Save Draft'}
                </button>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 hover:brightness-110 shadow-[0_0_20px_rgba(79,70,229,0.4)] transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50 flex-1 sm:flex-initial"
                >
                  <Send className="w-4 h-4" />
                  {isSubmitting && submittingTarget === 'ACTIVE'
                    ? isEditMode
                      ? 'Updating...'
                      : 'Publishing...'
                    : isEditMode
                      ? 'Update & Publish'
                      : 'Publish Task'}
                </button>
              </div>
            </div>
          </form>
        )}
      </main>

      {/* ========================================================= */}
      {/* MODAL: AGENT TASK SPECIFICATION PREVIEW */}
      {/* ========================================================= */}
      {isPreviewOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-2xl bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 text-white shadow-2xl relative max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#1b2542]">
              <h3 className="text-base font-bold font-sora text-white">
                Task Specification Preview
              </h3>
              <button
                type="button"
                aria-label="Close preview"
                onClick={() => setIsPreviewOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <p className="text-xs text-slate-400">
                Preview of the complete task specification configured for agents. Optional fields
                left blank are omitted automatically.
              </p>

              <div className="p-5 rounded-2xl border border-[#1e2a4a] bg-[#0d1428] space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className="text-[10px] font-bold text-indigo-400 uppercase tracking-wider">
                        {selectedCategory?.category_name || 'Category Pending'}
                      </span>
                      {formData.employer_name.trim() && (
                        <span className="text-[10px] font-semibold text-slate-300 px-2 py-0.5 rounded-full bg-[#151f38] border border-[#23315c]">
                          {formData.employer_name.trim()}
                        </span>
                      )}
                    </div>
                    <h4 className="text-lg font-bold font-sora text-white">
                      {formData.task_name || 'Untitled Task'}
                    </h4>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-950/60 text-emerald-400 border border-emerald-500/40 shrink-0">
                    {formData.positions_count || 1} position(s)
                  </span>
                </div>

                {formData.role_purpose.trim() && (
                  <div className="p-3 rounded-xl bg-[#090e1c] border border-[#1b2542]">
                    <span className="text-[10px] font-bold text-indigo-400 uppercase tracking-wider block mb-1">
                      Role Purpose
                    </span>
                    <p className="text-xs text-slate-200 leading-relaxed">
                      {formData.role_purpose.trim()}
                    </p>
                  </div>
                )}

                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                    Task Description
                  </span>
                  <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-line">
                    {formData.description || 'No detailed description specified yet.'}
                  </p>
                </div>

                {(formData.intended_outcome.trim() || formData.target_stakeholders.trim()) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    {formData.intended_outcome.trim() && (
                      <div className="p-3 rounded-xl bg-[#090e1c] border border-[#1b2542]">
                        <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">
                          Intended Outcome
                        </span>
                        <p className="text-slate-200">{formData.intended_outcome.trim()}</p>
                      </div>
                    )}
                    {formData.target_stakeholders.trim() && (
                      <div className="p-3 rounded-xl bg-[#090e1c] border border-[#1b2542]">
                        <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">
                          Target Stakeholders
                        </span>
                        <p className="text-slate-200">{formData.target_stakeholders.trim()}</p>
                      </div>
                    )}
                  </div>
                )}

                {formData.responsibilities.length > 0 && (
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">
                      Key Responsibilities
                    </span>
                    <ul className="list-disc pl-4 space-y-1 text-xs text-slate-200">
                      {formData.responsibilities.map((resp, idx) => (
                        <li key={idx}>{resp}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {(formData.deliverables_structured.length > 0 ||
                  formData.legacy_deliverables.trim() !== '') && (
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">
                      Expected Deliverables
                    </span>
                    {formData.deliverables_structured.length > 0 ? (
                      <ul className="space-y-1.5 text-xs text-slate-200">
                        {formData.deliverables_structured
                          .filter((d) => d.description.trim())
                          .map((d) => {
                            const metrics = [
                              d.target_quantity,
                              d.measurement_unit,
                              d.reporting_period,
                            ]
                              .filter((x) => x !== '' && x != null)
                              .join(' ');
                            return (
                              <li
                                key={d.id}
                                className="p-2.5 rounded-lg bg-[#090e1c] border border-[#1b2542]"
                              >
                                <span className="font-semibold text-white">{d.description}</span>
                                {metrics && (
                                  <span className="ml-2 px-2 py-0.5 rounded bg-emerald-950/60 text-emerald-300 border border-emerald-500/30 text-[10px] font-semibold">
                                    Target: {metrics}
                                  </span>
                                )}
                                {d.notes && (
                                  <p className="text-[11px] text-slate-400 mt-0.5">{d.notes}</p>
                                )}
                              </li>
                            );
                          })}
                      </ul>
                    ) : (
                      <p className="text-xs text-slate-300 whitespace-pre-line">
                        {formData.legacy_deliverables}
                      </p>
                    )}
                  </div>
                )}

                {(formData.mandatory_skills.length > 0 || formData.preferred_skills.length > 0) && (
                  <div className="space-y-2">
                    {formData.mandatory_skills.length > 0 && (
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                          Required Skills
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {formData.mandatory_skills.map((s) => (
                            <span
                              key={s}
                              className="px-2 py-0.5 rounded-lg bg-indigo-950/60 text-indigo-200 border border-indigo-500/40 text-[11px]"
                            >
                              {s}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    {formData.preferred_skills.length > 0 && (
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                          Preferred Skills
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {formData.preferred_skills.map((s) => (
                            <span
                              key={s}
                              className="px-2 py-0.5 rounded-lg bg-[#151f38] text-slate-300 border border-[#2b3a67] text-[11px]"
                            >
                              {s}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {formData.tools_and_resources.length > 0 && (
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                      Tools &amp; Resources
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {formData.tools_and_resources.map((tool) => (
                        <span
                          key={tool}
                          className="px-2 py-0.5 rounded-lg bg-amber-950/40 text-amber-200 border border-amber-500/35 text-[11px]"
                        >
                          {tool}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Compensation & Work arrangement badges */}
                <div className="flex flex-wrap items-center gap-2 text-xs pt-1">
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-950/60 text-emerald-400 font-semibold border border-emerald-500/40 flex items-center gap-1">
                    <DollarSign className="w-3.5 h-3.5" />
                    {previewPayoutText}
                  </span>

                  <span className="px-2.5 py-1 rounded-lg bg-[#151f38] text-slate-300 font-medium border border-[#23315c] flex items-center gap-1">
                    <Globe className="w-3.5 h-3.5 text-slate-400" />
                    {formData.work_arrangement}
                    {formData.location ? ` (${formData.location})` : ''}
                  </span>

                  {formData.working_hours && (
                    <span className="px-2.5 py-1 rounded-lg bg-[#151f38] text-slate-300 font-medium border border-[#23315c]">
                      {formData.working_hours}
                    </span>
                  )}

                  {formData.expected_duration && (
                    <span className="px-2.5 py-1 rounded-lg bg-[#151f38] text-slate-300 font-medium border border-[#23315c]">
                      Duration: {formData.expected_duration}
                    </span>
                  )}

                  <span className="px-2.5 py-1 rounded-lg bg-[#151f38] text-slate-300 font-medium border border-[#23315c] flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-slate-400" />
                    Deadline: {formData.application_deadline || 'Open'}
                  </span>
                </div>

                {(formData.payment_frequency || formData.payment_terms || formData.start_date || formData.work_conditions) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-300">
                    {formData.payment_frequency && (
                      <div>
                        <span className="text-slate-500">Payment Frequency:</span> {formData.payment_frequency}
                      </div>
                    )}
                    {formData.payment_terms && (
                      <div>
                        <span className="text-slate-500">Payment Terms:</span> {formData.payment_terms}
                      </div>
                    )}
                    {formData.start_date && (
                      <div>
                        <span className="text-slate-500">Start Date:</span> {formData.start_date}
                      </div>
                    )}
                    {formData.work_conditions && (
                      <div className="sm:col-span-2">
                        <span className="text-slate-500">Conditions:</span> {formData.work_conditions}
                      </div>
                    )}
                  </div>
                )}

                {/* Required Prerequisites */}
                <div className="p-3.5 rounded-xl bg-[#090e1c] border border-[#1b2542] space-y-2 text-xs">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    Required Agent Qualifications
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <span className="text-slate-500 block">Verified Experience</span>
                      <span className="font-bold text-slate-200">
                        {formData.minimum_experience_months
                          ? `${formData.minimum_experience_months} months`
                          : 'Open'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Mandatory Certifications</span>
                      <span className="font-bold text-slate-200">
                        {selectedCerts.length > 0
                          ? selectedCerts.map((c) => c.certification_name).join(', ')
                          : 'None Required'}
                      </span>
                    </div>
                    <div className="sm:col-span-2">
                      <span className="text-slate-500 block">Required Assessment Topics</span>
                      <span className="font-bold text-slate-200">
                        {formData.exam_required
                          ? selectedTopics.length > 0
                            ? selectedTopics
                                .map(
                                  (t) =>
                                    `${t.topic_name} (>=${t.configured_passing_score}%, ${
                                      t.is_mandatory ? 'Mandatory' : 'Optional'
                                    })`
                                )
                                .join('; ')
                            : 'Assessment Required'
                          : 'No Assessment Required'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => setIsPreviewOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#151f38] hover:bg-[#1c294d] text-white border border-[#2b3a67] transition-all cursor-pointer"
                >
                  Close Preview
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL: UNSAVED CHANGES WARNING */}
      {/* ========================================================= */}
      {isCancelModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 text-white shadow-2xl relative">
            <div className="flex items-center justify-between pb-3 border-b border-[#1b2542]">
              <h3 className="text-base font-bold font-sora text-white">Discard Unsaved Changes?</h3>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setIsCancelModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs sm:text-sm text-slate-300">
              <p>
                You have unsaved changes in this task specification form. If you leave now, any
                unsubmitted information will be lost.
              </p>
              <div className="pt-3 flex items-center justify-end gap-2 border-t border-[#1b2542]">
                <button
                  type="button"
                  onClick={() => setIsCancelModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white hover:bg-[#151f38] cursor-pointer"
                >
                  Continue Editing
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsCancelModalOpen(false);
                    navigate('/workforce/dashboard?tab=tasks');
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white shadow-md cursor-pointer"
                >
                  Discard &amp; Exit
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL: DELETE TASK CONFIRMATION */}
      {/* ========================================================= */}
      {isDeleteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-[#0b1020] rounded-2xl border border-[#1b2542] p-6 text-white shadow-2xl relative">
            <div className="flex items-center justify-between pb-3 border-b border-[#1b2542]">
              <h3 className="text-base font-bold font-sora text-white">Delete Task</h3>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => {
                  if (!isDeleting) setIsDeleteModalOpen(false);
                }}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs sm:text-sm text-slate-300">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-950/60 text-rose-400 border border-rose-500/40 flex items-center justify-center shrink-0">
                  <AlertCircle className="w-5 h-5" />
                </div>
                <div>
                  <p className="font-semibold text-white">
                    Are you sure you want to permanently delete this task?
                  </p>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    This action is permanent and cannot be undone. The task and all associated
                    requirements, topics, and applications will be permanently removed.
                  </p>
                </div>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-[#1b2542]">
                <button
                  type="button"
                  onClick={() => setIsDeleteModalOpen(false)}
                  disabled={isDeleting}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white hover:bg-[#151f38] cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={async () => {
                    if (!taskId) return;
                    setIsDeleting(true);
                    try {
                      await adminService.deleteTask(taskId);
                      navigate('/workforce/dashboard?tab=tasks');
                    } catch (err) {
                      setFormError(
                        err?.response?.data?.error || err.message || 'Failed to delete task.'
                      );
                      setIsDeleteModalOpen(false);
                    } finally {
                      setIsDeleting(false);
                    }
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white shadow-md disabled:opacity-50 cursor-pointer"
                >
                  {isDeleting ? 'Deleting...' : 'Delete Permanently'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
