# VerifyMesh: An Intelligent Credential Verification and Workforce Eligibility Gateway

**A Decoupled Two-Stage Qualification Verification and Workforce Allocation Platform**  
*Undergraduate Computer Science Capstone Project — Chapter 5 System Implementation & Testing*  
*Author:* **Daniel Obuya** | *Institution:* **Strathmore University** | *Repository:* [GitHub](https://github.com/Daniel-Obuya/VerifyMesh)

---

## 1. Executive Summary & Problem Statement

In decentralized workforce platforms, crowdsourcing networks, and distributed labor marketplaces, matching independent workers to operational tasks is frequently compromised by **self-reported credential fraud**, **resume embellishment**, and **manual administrative screening bottlenecks**.

**VerifyMesh** addresses this through a **Decoupled Two-Stage Evaluation Architecture** across three role-separated portals (**Agent**, **Workforce Officer**, and **Platform Administrator**):

1. **Stage 1 — Deterministic Eligibility Engine (Authoritative Gatekeeper):**
   - Evaluates candidate verified attributes in MySQL against mandatory task prerequisites using hard, auditable rules:
     - **Verified Tenure:** Workforce Officer- and supervisor-verified work experience (in months) must meet or exceed task minimums.
     - **Mandatory Certifications:** All task-required accreditation certifications must be `VERIFIED` and non-expired.
     - **Standardized Topic Assessments:** Candidate must satisfy the passing thresholds of all mandatory task-specific assessment topics (graded strictly server-side).
   - Candidates who fail any prerequisite receive a deterministic ineligibility status with an explicit blocking reason. **Ineligible candidates are never overridden by machine-learning predictions.**

2. **Stage 2 — Machine Learning Task Suitability Advisory Engine (`VerifyMesh_Stage2_Suitability_LR_v3`):**
   - Evaluates **only** Stage 1-eligible candidates to predict task-specific success probability $P(\text{task\_success} = 1)$.
   - Uses an L2-regularized **Logistic Regression v3** pipeline (`ColumnTransformer(StandardScaler)` + `LogisticRegression(C=0.5, penalty='l2', solver='lbfgs')`) trained on `5` non-redundant candidate–task interaction features (`verifymesh_stage2_suitability_pipeline_v3.joblib`).
   - Provides Workforce Officers with a calibrated continuous suitability score, advisory tiers (`Strong Fit` $\ge 0.60$, `Moderate Fit` $[0.48, 0.60)$, `Needs Review` $< 0.48$), and factor-level explanations to support human task allocation decisions. **Final assignment authority always remains with the human Workforce Officer.**

---

## 2. System Architecture, Roles & Workflow

### Role-Based Access Control (Three Roles)

VerifyMesh enforces strict server-side separation of duties across three application roles (plus a tokenized public supervisor reference verification portal):

- **Agent (`/dashboard`, `/profile`, `/tasks`, `/agent/assessment/*`):**
  - Registers via Email + OTP verification or Google OAuth, manages personal profile, declares skills and category specialisations (`agent_skills`, `agent_categories`), submits work experience with supervisor references, submits certifications (`credential_url` and/or secure PDF/JPG/PNG supporting documents), completes timed topic assessments, submits in-app retake appeals when locked out, discovers tasks with advisory skill-relevance scores, and applies to eligible tasks.
- **Workforce Officer (`/workforce/dashboard`, `/workforce/tasks/create`, `/workforce/tasks/:taskId/edit`):**
  - Reviews and approves/rejects pending certifications (with secure inspection of uploaded certificate documents), audits work experience and supervisor responses, reviews assessment retake requests (`GRANT_EXTRA_ATTEMPT` or `DENY`), authors tasks linked to the central skills catalogue, evaluates Stage 1 prerequisites alongside Stage 2 ML suitability predictions, schedules live verification checks, and assigns eligible applicants (with mandatory audited justification if overriding an advisory ML threshold).
- **Platform Administrator (`/platform-admin/dashboard`):**
  - Governs platform security and oversight: manages user accounts/roles/suspensions (with anti-lockout guards), streams MySQL `audit_logs`, monitors and revokes active user sessions, oversees credential verification governance statistics, administers the central `skills` catalogue, monitors system health, audits assessments, and inspects live ML Model v3 governance metrics.

```mermaid
graph TD
    A([Agent]) -->|1. Registers & Authenticates<br/>HMAC-SHA256 Session Token| B[Profile, Skills, Experience & Cert Uploads]
    B -->|2. Workforce Officer Reviews Evidence<br/>& Supervisor Reference Loop| C[(MySQL 8.0 Database)]
    A -->|3. Completes Timed Topic Assessments| D[Server-Side Scoring Engine]
    D -->|4. Persists Attempt & Topic Results| C

    subgraph Stage 1: Deterministic Eligibility Engine
        C -->|5. Evaluate Verified Exp, Certs & Topic Floors| E{Stage 1 Hard Gate}
        E -->|Fails Any Prerequisite| F[Ineligible / Explicit Blocking Reason]
    end

    subgraph Stage 2: ML Advisory Suitability Engine
        E -->|All Prerequisites Met| G[Build 5 Non-Redundant v3 Features]
        G -->|6. Logistic Regression v3 Pipeline<br/>verifymesh_stage2_suitability_pipeline_v3.joblib| H[Suitability Probability & Contributing Factors]
        H -->|7. Advisory Ranking & Explanations| I[Workforce Officer Dashboard]
        I -->|8. Human Assignment Decision| J[Assigned / Task In Progress]
    end

    C <-->|Governance, Audit Logs & Session Control| K([Platform Administrator])
```

---

## 3. Machine Learning Architecture & Reproducibility

VerifyMesh maintains complete separation between **offline research/benchmarking pipelines** under `ml/` and **deterministic runtime inference** in `src/`.

### Active Model Specifications (`VerifyMesh_Stage2_Suitability_LR_v3`)

| Parameter | Specification |
| :--- | :--- |
| **Model Type** | Scikit-Learn `Pipeline` (`ColumnTransformer(StandardScaler)` + `LogisticRegression(C=0.5, penalty='l2', solver='lbfgs', max_iter=1000)`) |
| **Model Selection Rationale** | Outperformed `RandomForestClassifier` (`Random_Forest_v3`) and `Dummy_Majority` on Scenario B grouped CV across ROC-AUC, PR-AUC, Brier Score, Log-Loss, ECE, and Balanced Accuracy while offering exact linear factor explainability. |
| **Active Model Artifact** | [`ml/models/verifymesh_stage2_suitability_pipeline_v3.joblib`](ml/models/verifymesh_stage2_suitability_pipeline_v3.joblib) (`SHA-256: 2897f781217895e6d7b285769132022e943e4ed9925e50a4e92938febc30f745`) |
| **Model Metadata** | [`ml/metadata/verifymesh_stage2_metadata_v3.json`](ml/metadata/verifymesh_stage2_metadata_v3.json) & [`docs/STAGE2_V3_MODEL_CARD.md`](docs/STAGE2_V3_MODEL_CARD.md) |
| **Training Dataset** | Scenario B synthetic simulation (`ml/experiments/stage2_refinement/scenario_b_data/task_suitability_training_v3.csv`, $N = 4,675$ Stage 1-eligible pairs across $1,924$ applicants and $30$ tasks; `62.61%` positive rate) |
| **Operational Threshold** | $\tau = 0.60$ (selected via inner grouped OOF CV maximizing Macro F1 subject to Positive Precision $\ge 0.68$) |
| **Advisory Tiers** | `Strong Fit` ($\ge 0.60$), `Moderate Fit` ($[0.48, 0.60)$), `Needs Review` ($< 0.48$) |
| **Cross-Validation Scheme** | 5 Seeds $\times$ 5 Folds = 25 Outer Folds (`StratifiedGroupKFold` grouped on `applicant_id`) |
| **Held-Out ROC-AUC** | **0.6767 ± 0.0177** (`Dummy_Majority = 0.5000`; `Random_Forest_v3 = 0.6720 ± 0.0183`) |
| **Held-Out PR-AUC (Average Precision)** | **0.7568 ± 0.0148** (`Dummy_Majority = 0.6261`; `Random_Forest_v3 = 0.7508 ± 0.0167`) |
| **Brier Score / 10-Bin ECE** | **0.2115 ± 0.0039** / **0.0317 ± 0.0094** |
| **At $\tau = 0.60$ (Precision / Recall / Macro F1)** | **72.52%** / **71.48%** / **0.6297** (`Balanced Accuracy = 63.05%`) |

> [!NOTE]
> **Synthetic Training Data Disclosure:** Stage 2 v3 was trained on Scenario B simulated workforce pairs (`ml/experiments/stage2_refinement/scenario_b_data/`) and has not yet been validated against real-world post-assignment employee outcomes. Runtime outputs and UI badges explicitly display this disclosure.

### Feature Contract (`STAGE2_V3_FEATURES` — 5 Non-Redundant Interaction Features)

Computed identically for training and live inference by [`src/stage2_feature_engineering.py`](src/stage2_feature_engineering.py):

| Index | Feature Name | Domain Significance | Standardized Coef ($\beta_j$) |
|---:|---|---|---:|
| 0 | `weighted_skill_margin` | Category-weighted competency surplus across task-required topics relative to cutoffs. | `+0.1388` |
| 1 | `min_skill_margin` | Smallest individual competency margin across required topics and overall pass mark (bottleneck depth). | `+0.3568` |
| 2 | `deficit_competencies_ratio` | Proportion of required competencies below passing cutoff in `[0.0, 1.0]` (deficit breadth; replaced collinear `weakest_link_deficit`). | `-0.0546` |
| 3 | `exp_surplus_tanh` | Saturating relevant verified experience surplus: $\tanh((\text{exp} - \text{min\_exp}) / 12.0)$ in `[-1.0, 1.0]`. | `+0.2420` |
| 4 | `difficulty_tier` | Ordinal task difficulty tier ($1.0 =$ Low, $2.0 =$ Medium, $3.0 =$ High). | `-0.3104` |

### Research & Reproducibility Scripts

- **Phase 5 Training, Benchmark & Metadata Export:** [`ml/experiments/stage2_refinement/train_and_serialize_stage2_v3.py`](ml/experiments/stage2_refinement/train_and_serialize_stage2_v3.py)
- **Synthetic Data Generator:** [`ml/experiments/task_specific_synthetic_data/generate_synthetic_dataset.py`](ml/experiments/task_specific_synthetic_data/generate_synthetic_dataset.py)
- **Experimental Notebook:** [`ml/notebooks/VerifyMesh_Task_Suitability_Experiment.ipynb`](ml/notebooks/VerifyMesh_Task_Suitability_Experiment.ipynb)
- **Phase 1–3 Benchmark Scripts:** `ml/experiments/stage2_refinement/run_phase1_benchmark.py`, `run_phase2_scenario_comparison.py`, `run_phase3_final_audit.py`

---

## 4. Repository Structure

```text
Verify_Mesh/
├── .env.example                     # Sanitized environment template (no secrets)
├── README.md                        # Master project documentation
├── requirements.txt                 # Python dependencies manifest
│
├── ml/                              # Machine Learning experiments, models & metadata
│   ├── README.md                    # ML architecture and benchmark documentation
│   ├── models/                      # Active v3 pipeline + preserved v2/v1 historical artifacts
│   ├── metadata/                    # Active v3 JSON metadata + preserved historical metadata
│   ├── notebooks/                   # Reproducible Jupyter notebook & Appendix A8 plots
│   ├── outputs/chapter5/            # Figures & tables for Chapter 5
│   └── experiments/                 # Synthetic data & Phase 1–5 benchmark scripts
│
├── backend/                         # Flask REST API backend
│   ├── app.py                       # Flask application factory & blueprint registration
│   ├── config.py                    # Environment config, session & upload security policies
│   ├── db.py                        # MySQL data access, deterministic eligibility & task logic
│   ├── auth_routes.py               # HMAC-SHA256 session tokens, Email OTP, Google OAuth
│   ├── session_manager.py           # Server-side MySQL session tracking, inactivity & revocation
│   ├── competency_routes.py         # Agent endpoints (profile, certs, skills, assessments, tasks)
│   ├── admin_routes.py              # Workforce Officer endpoints (tasks, verifications, reviews)
│   ├── platform_admin_routes.py     # Platform Admin endpoints (governance, sessions, ML, audit logs)
│   ├── file_security.py             # Magic-byte validation & UUID certificate storage utilities
│   ├── skills_and_docs.py           # Skills catalogue, task matching & governance aggregates
│   ├── retake_requests.py           # In-app assessment retake appeal & officer review workflow
│   ├── email_service.py             # SMTP OTP, supervisor reference & password reset emails
│   ├── schema.sql                   # Base MySQL schema
│   └── migrations/                  # Incremental database migrations (002–018)
│
├── frontend/                        # React 19 / Vite 8 / Tailwind CSS 4 client
│   ├── package.json
│   └── src/
│       ├── pages/                   # AgentDashboard, ProfilePage, AssessmentPage, CreateTaskPage, AdminDashboard, PlatformAdminDashboard, etc.
│       ├── components/              # Auth, common (ActiveSessionsPanel, ChangePasswordPanel, SessionWarningModal), dashboard modals, ui
│       ├── context/                 # AuthContext & ThemeContext
│       └── services/                # Native fetch/XHR API client (api.js) & domain services
│
├── src/                             # Shared Stage 2 ML inference package
│   ├── stage2_feature_engineering.py# Single source of truth for Stage 2 feature calculation & explanations
│   └── task_suitability_inference.py# Stage 2 LR v3 pipeline loader & inference engine
│
├── tests/                           # Python unittest suites (RBAC, eligibility, uploads, skills, retakes, ML)
└── docs/                            # Model Card, handover notes, testing & repository docs
```

---

## 5. Setup & Installation Guide

### Prerequisites
- **Python:** 3.10+ (developed with 3.13)
- **Node.js:** 18.x / 20.x+ (with `npm`)
- **Database:** MySQL Server 8.0+

### Step 1: Configure Environment
```bash
cp .env.example .env
```
Configure MySQL credentials, `SECRET_KEY` (used for signing HMAC-SHA256 session tokens), optional `GOOGLE_CLIENT_ID`, and SMTP settings inside `.env`.

### Step 2: Python Virtual Environment
```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

### Step 3: MySQL Database Initialization & Migrations
Create `verifymesh_db`, import `backend/schema.sql`, and execute the migrations in `backend/migrations/` (`002` through `018`).

### Step 4: Install & Build Frontend Client
```powershell
cd frontend
npm install
npm run build
cd ..
```

### Step 5: Run Development Servers
```powershell
# Terminal 1 — Flask API (http://127.0.0.1:5000, health at /api/health)
.\.venv\Scripts\python.exe backend\app.py

# Terminal 2 — React / Vite Client (http://localhost:5173)
cd frontend
npm run dev
```

---

## 6. Authentication, Session Model & API Overview

VerifyMesh authenticates requests using **HMAC-SHA256 signed session-bound bearer tokens** (`base64url(payload).hmac_hex`) issued by `backend/auth_routes.py` and bound to live records in MySQL `user_sessions` via `backend/session_manager.py`. Unlike purely stateless tokens, every request validates both the HMAC signature and active session status—enabling immediate revocation and role-specific inactivity timeouts (**15 min** Platform Admin, **20 min** Workforce Officer, **30 min** Agent; **8 hr** absolute cap).

### Core Endpoints by Blueprint

| Blueprint | Method & Endpoint | Role Access | Purpose |
| :--- | :--- | :---: | :--- |
| **System** | `GET /api/health` | Public | MySQL health + runtime Stage 2 LR v3 metadata & SHA-256 |
| **Auth** | `POST /api/auth/register`, `/verify-email`, `/login`, `/google`, `/forgot-password` | Public | Account signup + Email OTP, Google OAuth, password reset, session login |
| **Auth** | `POST /api/auth/logout`, `/change-password`, `GET /api/auth/sessions` | Authenticated | Session termination, credential updates, active device management |
| **Agent** | `GET/PUT /api/competency/profile`, `POST /api/competency/certifications`, `GET /api/competency/certifications/<id>/document` | Agent | Profile editing, URL/document certification uploads, IDOR-safe file retrieval |
| **Agent** | `GET/POST/DELETE /api/competency/profile/skills`, `PUT /api/competency/profile/categories` | Agent | Self-declared skills catalogue management & category specialisations |
| **Agent** | `GET /api/competency/tasks`, `POST /api/competency/tasks/<id>/apply` | Agent | Stage 1 eligibility evaluation, advisory skill match, gated task applications |
| **Agent** | `POST /api/competency/topics/<id>/start-attempt`, `/submit`, `/retake-request` | Agent | Timed topic assessments, server-side grading, in-app retake appeals |
| **Workforce Officer** | `GET/POST/PUT /api/admin/tasks`, `GET /api/admin/tasks/<id>/applications` | Workforce Officer | Task authoring, Stage 1 + Stage 2 ML applicant review & staffing assignment |
| **Workforce Officer** | `GET /api/admin/verifications`, `GET .../certifications/<id>/document`, `POST .../review`, `GET/POST /api/admin/retake-requests` | Workforce Officer | Evidence inspection, credential/experience verification, retake appeal decisions |
| **Platform Admin** | `GET /api/platform-admin/overview`, `/users`, `/audit-logs`, `/sessions`, `/credentials/governance`, `GET/POST/PUT /api/platform-admin/skills`, `GET /api/platform-admin/ml-model` | Platform Admin | Governance telemetry, user/session control, audit logs, skills catalogue, ML governance |

*(Note: Legacy `POST /api/competency/evaluate` is explicitly retired with `HTTP 410` because eligibility is always evaluated server-side per agent–task pair.)*

---

## 7. Automated Testing & Technology Stack

Run targeted or full `unittest` suites from the project root with `.venv` active (note: live MySQL and frontend build checks require local MySQL running):

```powershell
# Feature engineering & Stage 2 inference parity
.\.venv\Scripts\python.exe -m unittest tests\test_phase3_feature_engineering.py -v

# Certificate uploads, IDOR/RBAC, skills integration & task matching
.\.venv\Scripts\python.exe -m unittest tests\test_cert_docs_and_skills_integration.py -v

# In-app assessment retake appeal & Workforce Officer approval workflow
.\.venv\Scripts\python.exe -m unittest tests\test_retake_requests.py -v

# Frontend production bundle check
npm --prefix frontend run build
```

### Verified Technology Stack
- **Frontend Client:** React 19 (`^19.2.8`), Vite 8 (`^8.3.0`), React Router 7 (`^7.18.4`), Tailwind CSS 4 (`^4.3.3`), Lucide React, `@react-oauth/google`, native `fetch` / `XMLHttpRequest` (`frontend/src/services/api.js`)
- **Backend API:** Python 3, Flask (`>=3.0.0`), Flask-CORS, PyMySQL (`>=1.1.0`), Werkzeug Security (PBKDF2 password hashing), `google-auth`, HMAC-SHA256 session-bound tokens
- **Database:** MySQL 8.0+ (InnoDB, ACID transactions, normalized relational schema)
- **Machine Learning:** Scikit-Learn (`>=1.4.0`), Joblib, Pandas, NumPy, Matplotlib, Seaborn

---

## 8. License & Academic Context

Licensed under the **MIT License** (see [`LICENSE`](LICENSE)). Developed as an undergraduate Computer Science capstone project at **Strathmore University**.
