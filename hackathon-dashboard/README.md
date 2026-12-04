# Hackathon College Registration Management Dashboard

A full-stack institutional registration, ranking leaderboard, and role-governed user access portal built with **React (Vite + React Router + Chart.js)** on the frontend and **Node.js + Express + MongoDB Multi-Cluster** REST APIs on the backend.

---

## Role-Based Access Control (3 Roles Only)

The portal supports **only three roles** across backend RBAC, invitation links, mail management, and frontend routing:

| Role | Scope | `.env` Allowlist Required | Access & Capabilities |
| :--- | :--- | :--- | :--- |
| **`Super Admin`** | Portal-wide | Yes (`SUPER_ADMIN_EMAILS`) | Full portal access: Dashboard Overview, college drill-downs, **Mail Management** (`/admin/mails`), and **User Control** (`/super-admin/users` — inspect full user details including phone, edit accounts, reset 2FA QR, toggle website access, and permanently delete accounts). |
| **`Admin`** | Portal-wide (`Admin` routes only) | Yes (`ADMIN_EMAILS`) | All-college Dashboard Overview & drill-downs, plus **Mail Management** (`/admin/mails` — search, add single mail with role/college, bulk `.xlsx`/`.csv` upload, multi-select delete, send tokenized invitations, activate/remove access). **Blocked (`403`) from `/super-admin/users`.** |
| **`TPO`** | Single Assigned College Only | No | Invited or registered under one institution. Views Dashboard Overview, College Profile, and Students **strictly for their assigned `collegeId` (`403` on other colleges)**. **Blocked (`403`) from Admin & Super Admin portals.** |

> **Strict `.env` Admin Allowlist:** When `STRICT_ENV_ADMIN_ALLOWLIST=true` (or `SUPER_ADMIN_EMAILS` / `ADMIN_EMAILS` are configured in `backend/.env`), **only** those allowlisted email addresses can hold `Super Admin` or `Admin` roles and open admin portals. Legacy/external admins not listed in `.env` cannot access Admin or Super Admin routes, and demo login is disabled (`403 DEMO_LOGIN_DISABLED`).

---

## Key Features

### 1. Authentication, Registration & 2FA
- **Registration (`/register`)**:
  - Collects **Email Address**, **Full Name** (required & formatted), **Phone Number** (required, 10–15 digits), and **Institution** (from live MongoDB colleges or custom college name).
  - Prevents registering an already registered email with a different college (`409 EMAIL_ALREADY_REGISTERED_OTHER_COLLEGE`).
  - Verifies Email OTP, generates a TOTP QR code (`Google Authenticator` or `Microsoft Authenticator` only), and confirms the 6-digit code to activate the account.
- **Sign In (`/login` & `/verify-otp`)**:
  - First-time / non-2FA accounts verify via 6-digit Email OTP (`Resend` API or `SMTP`).
  - Registered 2FA accounts sign in directly with their Authenticator QR/code, or click **Send Mail OTP** → verify email OTP → scan the updated QR code → confirm 6-digit authenticator code to log in.
- **Role-Locked Tokenized Invitations (`/register?invite=<token>` & `/login?invite=<token>`)**:
  - Invitations sent from **Mail Management** embed a single-use SHA-256-hashed token (`invitationTokenHash`, 7-day expiry).
  - `TPO` invitations pre-fill and lock both the `TPO` role and assigned college; `Admin` and `Super Admin` invitations activate directly for their specified role without requiring a college.

### 2. Mail Management (`/admin/mails` — `Admin` & `Super Admin`)
- Search and filter accounts by **Role** (`TPO`, `Admin`, `Super Admin`) and **Status** (`Invitation Sent`, `Not Sent`, `Account Activated`, `Not Activated`, `Active Access`, `Access Removed`).
- **Add Single Mail**: Assign role (`TPO`, `Admin`, or `Super Admin` when signed in as Super Admin) and required college for `TPO`.
- **Upload Bulk Excel**: Import `.xlsx` or `.csv` sheets (`email`, `role`, `college`, `fullName`, `phone`) with fallback `defaultRole` and `defaultCollegeId`.
- **Send Invitation**: Sends role- and college-scoped invitation emails via Resend/SMTP and tracks `Invitation Sent` & `Account Activated` badges.
- **Remove / Activate Access** & **Delete Mail** (checkbox multi-select permanent delete).

### 3. Super Admin User Control (`/super-admin/users` — `Super Admin` Only)
- Inspect full user records (ID, name, email, phone, role, college, invitation status, 2FA link status, login count, last login).
- Edit profile, reassign role (`Super Admin`, `Admin`, `TPO`) or institution, reset 2FA QR, toggle website access, or delete single/bulk user accounts.

### 4. Read-Only Multi-Cluster MongoDB & Traffic Guard
- **Strict Read-Only External Clusters**: Hackathon clusters (`cluster1`, `cluster2`, `cluster3`) are wrapped with `wrapReadOnlyDb` to reject any write operation (`READ_ONLY_VIOLATION`), while portal auth, users, OTPs, and sessions live in the dedicated `DASHBOARD_MONGODB_URI` (`hackathon_dashboard`) database.
- **Traffic Guard Middleware**: Queues simultaneous request bursts with staggered pacing (`MAX_CONCURRENT_REQUESTS`, `QUEUE_DELAY_MS`, `MAX_QUEUE_LENGTH`, `EMAIL_PACE_MS`) to protect database and email stability under concurrent load.

---

## Project Architecture

```text
hackathon-dashboard/
├── backend/
│   ├── config/        (constants.js, db.js, env.js, mongoSchemaMap.js, apDistricts.js)
│   ├── controllers/   (authController, dashboardController, leaderboardController, studentController, collegeController, adminController, superAdminController)
│   ├── middleware/    (authMiddleware, roleMiddleware, trafficGuardMiddleware, validateMiddleware, errorMiddleware)
│   ├── routes/        (index.js, authRoutes, dashboardRoutes, leaderboardRoutes, studentRoutes, collegeRoutes, adminRoutes, superAdminRoutes)
│   ├── services/      (authService, userManagementService, mongoDataStore, analyticsService, rankingService, studentService, collegeService, adminService, emailService)
│   ├── scripts/       (seedDashboardDb.js, importPendingStudents.js)
│   ├── utils/         (totpUtils, otpUtils, sessionUtils, exportUtils, xlsxUtils, validationUtils, responseUtils)
│   ├── tests/
│   │   └── api.test.js
│   ├── .env.example
│   └── server.js
├── frontend/
│   └── src/
│       ├── components/ (Layout, ProtectedRoute, CollegeLeaderboardSection, TrendChart, BreakdownBars, PaginationBar, RankBadge, StatusBadge, CollegeAvatar, BrandLogo, ChristmasBackdrop)
│       ├── context/    (AuthContext, ToastContext)
│       ├── hooks/      (useAutoRefresh, useChristmasTheme)
│       ├── pages/      (LoginPage, RegisterPage, VerifyOtpPage, DashboardPage, CollegeProfilePage, AdminMailsPage, SuperAdminUsersPage)
│       ├── services/   (api.js)
│       └── App.jsx
└── README.md
```

---

## Installation & Configuration

### Prerequisites
- Node.js `v18+` (tested on `v26.13.0`)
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
- **Database URIs**:
  - `DATA_SOURCE=mongodb`
  - `EXTERNAL_CLUSTERS_READ_ONLY=true`
  - `STRICT_READ_ONLY_CLUSTERS=true`
  - `DASHBOARD_MONGODB_URI=<dedicated auth/dashboard MongoDB URI>`
  - `CLUSTER_1_MONGODB_URI` / `CLUSTER_2_MONGODB_URI` / `CLUSTER_3_MONGODB_URI` *(Read-only external hackathon clusters)*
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

### Dashboard, Leaderboard, Colleges & Students
- `GET /api/dashboard/summary` *(Admins view all or filter `?collegeId=...`; `TPO` restricted strictly to own `collegeId`)*
- `GET /api/leaderboard` / `GET /api/leaderboard/top-three` / `GET /api/leaderboard/export`
- `GET /api/colleges` / `GET /api/colleges/:id` *(`TPO` restricted strictly to own `collegeId`)*
- `GET /api/students` / `GET /api/students/:id` *(`TPO` restricted strictly to own `collegeId`)*

### Admin Portal (`Admin` & `Super Admin` only)
- `GET /api/admin/summary` / `GET /api/admin/colleges`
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
# Backend unit & API integration tests
cd hackathon-dashboard/backend
npm test

# Frontend production bundle
cd ../frontend
npm run build
```
