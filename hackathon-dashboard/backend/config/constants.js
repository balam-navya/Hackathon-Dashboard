const ROLES = {
  TPO: 'TPO',
  ADMIN: 'Admin',
  SUPER_ADMIN: 'Super Admin'
};

const ADMIN_ROLES = [ROLES.SUPER_ADMIN, ROLES.ADMIN];

const REPRESENTATIVE_ROLES = [
  ROLES.TPO
];

const REGISTRATION_STATUSES = [
  'Confirmed',
  'Pending Verification',
  'Shortlisted',
  'Waitlisted'
];

module.exports = {
  ROLES,
  ADMIN_ROLES,
  REPRESENTATIVE_ROLES,
  REGISTRATION_STATUSES
};
