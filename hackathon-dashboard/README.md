# Hackathon College Registration Management Dashboard

A full-stack institutional registration, ranking leaderboard, and role-governed user access portal built with **React (Vite + React Router)** on the frontend and **Node.js + Express + MongoDB Multi-Cluster** REST APIs on the backend.

---

## Role-Based Access Control (3 Roles Only)

The portal supports **only three roles** across backend RBAC, tokenized invitation links, mail management, and frontend routing:

| Role | Institutional View | `.env` Allowlist Required | Access & Capabilities |
| :--- | :--- | :--- | :--- |
| **`Super Admin`** | Curated **58-college** institutional directory (`curatedColleges.js`) when `CURATED_COLLEGES_ONLY=true` (or full `cluster2.colleges` when `false`) | Yes (`SUPER_ADMIN_EMAILS`) | Full portal access: Dashboard Overview, Rank Table & College Profile drill-downs, Rank Table college deletion, **Mail Management** (`/admin/mails` with `TPO`/`Admin`/`Super Admin` role assignment), and **User Control** (`/super-admin/users` — inspect full user details including phone, edit accounts, reset 2FA QR, toggle access, and permanently delete accounts). |
| **`Admin`** | Curated **58-college** institutional list (`curatedColleges.js`) with scoped student registrations, pending, & completed counts | Yes (`ADMIN_EMAILS`) | Curated Dashboard Overview & College Profile drill-downs, Rank Table college deletion, and **Mail Management** (`/admin/mails` — `Sl.No`, search, add single mail for `TPO`/`Admin`, bulk `.xlsx`/`.csv` TPO sheet upload, multi-select delete, send tokenized invitations, activate/remove access). **Blocked (`403`) from `/super-admin/users`.** |
| **`TPO`** | Assigned college's dataset (`curated` for curated TPOs, `cluster2` otherwise) | No | Invited or registered under one institution. Sees **Your College Position** banner, Rank Table (`Compare`, `Rank`, `College Name`, `Code`, `Location`, `Total Registrations`, `Completed Registrations`, `Pending`), Side-by-Side Comparison (`Total Registrations`, `Pending`, `Completed Registrations`), and **College Profile** (`/college-profile`) **strictly for their assigned `collegeId` (`403` on other colleges)**. **Blocked (`403`) from Admin & Super Admin portals.** |

> **Strict `.env` Admin Allowlist:** When `STRICT_ENV_ADMIN_ALLOWLIST=true` (or `SUPER_ADMIN_EMAILS` / `ADMIN_EMAILS` are configured in `backend/.env`), **only** those allowlisted email addresses can hold `Super Admin` or `Admin` roles and open admin portals. Note that `.env` is local-only; for Render deployments, configure `SUPER_ADMIN_EMAILS` and `ADMIN_EMAILS` in the Render service Environment tab.

---

## Key Features

### 1. Authentication, Registration & 2FA
- **Registration (`/register`)**:
  - Collects **Email Address**, **Full Name** (required & formatted), **Phone Number** (required, 10–15 digits), and **Institution** (from live MongoDB colleges or custom college name).
  - Prevents registering an already registered email with a different college (`409 EMAIL_ALREADY_REGISTERED_OTHER_COLLEGE`).
  - Verifies Email OTP, generates a TOTP QR code (`Google Authenticator` or `Microsoft Authenticator`), and confirms the 6-digit code to activate the account.
- **Sign In (`/login` & `/verify-otp`)**:
  - First-time / non-2FA accounts verify via 6-digit Email OTP (`Resend` API or `SMTP`).
  - Registered 2FA accounts sign in directly with their Authenticator code, or click **Send Mail OTP** → verify email OTP → scan QR code → confirm 6-digit authenticator code to log in.
  - Supports `SameSite=None; Secure` cookies and `Authorization: Bearer` token fallback for cross-origin production deployments (`trust proxy` enabled).
- **Role-Locked Tokenized Invitations (`/register?invite=<token>` & `/login?invite=<token>`)**:
  - Invitations sent from **Mail Management** embed a single-use SHA-256-hashed token (`invitationTokenHash`, 7-day expiry).
  - `TPO` invitations pre-fill and lock both the `TPO` role and assigned college; `Admin` and `Super Admin` invitations activate directly for their specified role without requiring a college.

### 2. Dashboard, Rank Table, Comparison & College Profile
- **Portal Summary & Rank Table (`/dashboard`)**:
  - **Admin / Super Admin** see summary KPIs (**Total Colleges**, **Total Registrations**, **Completed Registrations**, **Pending**) computed strictly across the curated 58-college directory (without adding unlisted colleges) using total student headcount (including team members, without counting team leaders separately as individuals, and preserving duplicate retry submissions).
  - **Rank Table** displays `Compare | Rank | College Name | Code | Location | Total Registrations | Completed Registrations | Pending` (plus `Delete` action for Admins & Super Admins, backed by `hackathon_dashboard.deleted_colleges` so external read-only clusters are never modified).
  - **CSV & Excel (`.xlsx`) Export**: Downloads filtered & sorted standings (`Rank, College Name, Code, Location, Total Registrations, Completed Registrations, Pending`).
- **Side-by-Side Comparison**:
  - Selecting up to 3 institutions compares **Total Registrations**, **Pending**, and **Completed Registrations** side by side.
- **College Profile (`/college-profile` & `/colleges/:id`)**:
  - Displays KPI cards for **Overall Competition Rank**, **Total Students**, **Completed Registrations**, and **Pending**, along with Institutional Details, Authorized Representatives, Departments / Registered Events breakdowns, and full database **Team & Member Details** (Team Leader + all Team Members) and **Individual Student Details** filterable by `All`, `Completed`, or `Pending`.
- **Locations Filter**:
  - Filters across all 29 Andhra Pradesh districts (`apDistricts.js`) as well as non-AP locations (e.g., `Keesara`, `Khammam`) with per-location counts.

### 3. Smooth Precision Search & Mobile-Responsive UI
- **Tokenized Precision Search**:
  - Backend [`searchUtils.js`](backend/utils/searchUtils.js) performs multi-token AND matching, punctuation/apostrophe normalization (e.g., `"dr mahesh"`, `"st ann"`), and prefix relevance ranking across colleges, students, and mail/user lists.
  - Frontend [`useSmoothSearch.js`](frontend/src/hooks/useSmoothSearch.js) and [`SearchInputBox.jsx`](frontend/src/components/SearchInputBox.jsx) cancel stale in-flight requests via `AbortController`, support `0ms` clear / `Escape` / `Enter` flush, and display a subtle inline spinner without dimming tables.
- **Mobile-Ready Navigation & Layouts**:
  - Top navigation tabs, compact role badge, **Refresh**, and **Sign Out** stay directly accessible inside the navbar on mobile phones (no hidden hamburger menu drawer).
  - Responsive 2×2 KPI grids, single-column mobile forms/filters, scrollable modals (`100dvh`), and horizontal touch-scroll wrappers for data tables.

### 4. Mail Management (`/admin/mails` — `Admin` & `Super Admin`)
- Search and filter accounts (`Sl.No` numbered rows) by **Role** (`TPO`, `Admin`, `Super Admin`) and **Status** (`Invitation Sent`, `Not Sent`, `Account Activated`, `Not Activated`, `Active Access`, `Access Removed`).
- **Add Single Mail**: Assign role (`TPO`, `Admin`, or `Super Admin` when signed in as Super Admin) and required college for `TPO`.
- **Upload Bulk Excel**: Import `.xlsx` or `.csv` sheets supporting standard columns as well as TPO sheets (`Sl.No`, `Name of the College`, `Type of college`, `District`, `Name of the TPO`, `Contact # of the TPO`, `Email ID`), cleaning slash-separated phone numbers, spaced emails, and unlisted colleges.
- **Send Invitation**, **Remove / Activate Access**, and checkbox multi-select **Delete Mail**.

### 5. Super Admin User Control (`/super-admin/users` — `Super Admin` Only)
- Inspect full user records (`Sl.No`, ID, name, email, phone, role, college, invitation status, 2FA link status, login count, last login).
- Edit profile, reassign role (`Super Admin`, `Admin`, `TPO`) or institution, reset 2FA QR, toggle website access, or permanently delete single/bulk user accounts.

### 6. Read-Only Multi-Cluster MongoDB, Typo Matching & Traffic Guard
- **Strict Read-Only External Clusters**: Hackathon clusters (`cluster1`, `cluster2`, `cluster3`) are wrapped with `wrapReadOnlyDb` to reject any write operation (`READ_ONLY_VIOLATION`). In curated production mode, `cluster1` loads pending/completed registrations only (`spheronix_db`), `cluster2` supplies participating institutions/registrations, and `cluster3` registration `approved` status maps into **Completed Registrations** alongside `success`/`confirmed`. Portal auth, users, OTPs, sessions, custom colleges, and soft-deleted colleges live in the dedicated `DASHBOARD_MONGODB_URI` (`hackathon_dashboard`) database.
- **Typo-Tolerant & Starting-Name College Matching**: [`mongoSchemaMap.js`](backend/config/mongoSchemaMap.js) normalizes common student-entered typos/abbreviations and trailing `(Autonomous)` / city / district suffixes against [`curatedColleges.js`](backend/config/curatedColleges.js), without merging unrelated `Degree`, `MBA`, `MCA`, `Pharmacy`, `Polytechnic`, or `Arts` institutions.
- **Render Keep-Alive & Traffic Guard**: [`keepAlive.js`](backend/keepAlive.js) runs only when `RENDER` is set, pinging `${RENDER_EXTERNAL_URL || 'https://hackathon-dashboard-backend-0um8.onrender.com'}/health` every 5 minutes (with a 30s initial delay, 20s timeout, and up to 2 retries). Traffic Guard queues simultaneous request bursts with staggered pacing (`MAX_CONCURRENT_REQUESTS`, `QUEUE_DELAY_MS`, `MAX_QUEUE_LENGTH`, `EMAIL_PACE_MS`) to protect database and email stability under concurrent load.

---

## Project Architecture

```text
hackathon-dashboard/
├── backend/
│   ├── config/        (apDistricts.js, constants.js, curatedColleges.js, db.js, env.js, mongoSchemaMap.js)
│   ├── controllers/   (adminController, authController, collegeController, dashboardController, leaderboardController, studentController, superAdminController)
│   ├── middleware/    (authMiddleware, errorMiddleware, roleMiddleware, trafficGuardMiddleware, validateMiddleware)
│   ├── routes/        (index.js, adminRoutes, authRoutes, collegeRoutes, dashboardRoutes, leaderboardRoutes, studentRoutes, superAdminRoutes)
│   ├── services/      (adminService, analyticsService, authService, collegeService, dataStore, emailService, mongoDataStore, rankingService, studentService, userManagementService)
│   ├── scripts/       (importPendingStudents.js, seedDashboardDb.js)
│   ├── utils/         (exportUtils, otpUtils, responseUtils, searchUtils, sessionUtils, totpUtils, validationUtils, xlsxUtils)
│   ├── tests/
│   │   └── api.test.js
│   ├── .env.example
│   ├── keepAlive.js
│   ├── package.json
│   └── server.js
├── frontend/
│   ├── public/
│   └── src/
│       ├── components/ (BrandLogo, BreakdownBars, ChristmasBackdrop, CollegeAvatar, CollegeLeaderboardSection, CollegeToolbar, Layout, PaginationBar, ProtectedRoute, RankBadge, SearchInputBox, StatusBadge, TrendChart)
│       ├── context/    (AuthContext, ToastContext)
│       ├── hooks/      (useAutoRefresh, useChristmasTheme, useSmoothSearch)
│       ├── pages/      (AdminMailsPage, CollegeProfilePage, DashboardPage, LoginPage, RegisterPage, SuperAdminUsersPage, VerifyOtpPage)
│       ├── services/   (api.js)
│       ├── styles/     (common.css, dashboard.css, leaderboard.css, login.css, students.css)
│       └── App.jsx
└── README.md
```

---

## Installation & Configuration

### Prerequisites
- Node.js `v18+` (`engines.node >= 18`, tested on `v26.13.0`)
- npm `v9+`

### 1. Install Dependencies
```bash
cd hackathon-dashboard/backend
npm install

cd ../frontend
npm install
```

### 2. Configure `backend/.env`
Copy `hackathon-dashboard/backend/.env.example` to `hackathon-dashboard/backend/.env` and set:
- **Database URIs & Dataset Scopes**:
  - `DATA_SOURCE=mongodb`
  - `EXTERNAL_CLUSTERS_READ_ONLY=true`
  - `STRICT_READ_ONLY_CLUSTERS=true`
  - `CURATED_COLLEGES_ONLY=true` *(Restricts both `Admin` and `Super Admin` views strictly to the 58 curated colleges and scopes `cluster1` to pending/completed registrations only)*
  - `CLUSTER2_COLLEGES_ONLY=true` *(Fetches external colleges strictly from `cluster2.colleges`)*
  - `DASHBOARD_MONGODB_URI=<dedicated auth/dashboard MongoDB URI>`
  - `CLUSTER_1_MONGODB_URI` (`CLUSTER_1_DB_NAME=spheronix_db`) / `CLUSTER_2_MONGODB_URI` (`CLUSTER_2_DB_NAME=spheronix_db`) / `CLUSTER_3_MONGODB_URI` (`CLUSTER_3_DB_NAME=spheronix_db`) *(Read-only external hackathon clusters)*
- **CORS & Render Deployment**:
  - `FRONTEND_URL` / `FRONTEND_URLS` *(Comma-separated allowed browser origins for production CORS)*
  - `RENDER_EXTERNAL_URL` *(Public Render backend URL used by `keepAlive.js` when `RENDER` is set)*
- **Email Delivery** (`RESEND_API_KEY` + `RESEND_FROM`, or `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`)
- **Strict Admin Portal Allowlist**:
  ```env
  STRICT_ENV_ADMIN_ALLOWLIST=true
  SUPER_ADMIN_EMAILS=superadmin@example.com
  ADMIN_EMAILS=admin@example.com
  ```

---

## Running Locally

Start both servers in separate terminals:

### Terminal 1 — Backend API (`http://localhost:5000`)
```bash
cd hackathon-dashboard/backend
npm start
```

### Terminal 2 — React Vite Frontend (`http://localhost:3000`)
```bash
cd hackathon-dashboard/frontend
npm run dev
```

Open **`http://localhost:3000/login`** in your browser.

---

## REST API Endpoints

### Auth & Invitations
- `GET /health` *(Lightweight plain-text `200 "ok"` health check placed above CORS/auth for Render keep-alive)*
- `GET /api/health`
- `GET /api/auth/colleges`
- `GET /api/auth/invite?token=...`
- `POST /api/auth/register/send-otp`
- `POST /api/auth/register/verify-otp`
- `POST /api/auth/register/verify-2fa`
- `POST /api/auth/send-otp`
- `POST /api/auth/verify-otp`
- `POST /api/auth/login/verify-email-otp`
- `POST /api/auth/login/confirm-2fa`
- `POST /api/auth/logout`
- `GET /api/auth/session`
- `GET /api/auth/me`

### Dashboard, Leaderboard, Colleges & Students (Role-Scoped)
- `GET /api/dashboard/summary` *(`Admin` & `Super Admin`: curated 58 scope when `CURATED_COLLEGES_ONLY=true`; `TPO`: strictly own `collegeId`)*
- `GET /api/leaderboard` / `GET /api/leaderboard/top-three` / `GET /api/leaderboard/export`
- `GET /api/colleges` / `GET /api/colleges/:id` *(`TPO` restricted strictly to own `collegeId`)*
- `GET /api/students` / `GET /api/students/:id` *(`TPO` restricted strictly to own `collegeId`)*

### Admin Portal (`Admin` & `Super Admin` only)
- `GET /api/admin/summary` / `GET /api/admin/colleges` / `DELETE /api/admin/colleges/:id`
- `GET /api/admin/users` / `POST /api/admin/users`
- `GET /api/admin/mails` / `POST /api/admin/mails` / `POST /api/admin/mails/bulk` / `DELETE /api/admin/mails`
- `POST /api/admin/mails/send-invitation` / `PATCH /api/admin/mails/:id/access`

### Super Admin Portal (`Super Admin` only)
- `GET /api/super-admin/users`
- `PATCH /api/super-admin/users/:id`
- `DELETE /api/super-admin/users/:id` / `DELETE /api/super-admin/users`

---

## Running Tests & Production Build

```bash
# Backend unit & API integration tests (27 tests)
cd hackathon-dashboard/backend
npm test

# Frontend production bundle
cd ../frontend
npm run build
```
