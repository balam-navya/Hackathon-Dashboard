function isValidEmail(email) {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) && trimmed.length <= 254;
}

function isValidOtp(otp) {
  if (typeof otp !== 'string' && typeof otp !== 'number') return false;
  return /^\d{6}$/.test(String(otp).trim());
}

function normalizePhone(rawPhone) {
  const cleaned = String(rawPhone ?? '')
    .trim()
    .replace(/[\s().-]+/g, '');
  if (!cleaned) return '';
  return cleaned;
}

function isValidPhone(rawPhone) {
  const normalized = normalizePhone(rawPhone);
  if (!normalized) return false;
  const digitsOnly = normalized.replace(/^\+/, '');
  return /^\d{10,15}$/.test(digitsOnly);
}

function parsePagination(query = {}, defaultLimit = 10, maxLimit = 100) {
  const pageRaw = Number.parseInt(query.page, 10);
  const limitRaw = Number.parseInt(query.limit, 10);
  const page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1;
  const limit =
    Number.isFinite(limitRaw) && limitRaw > 0
      ? Math.min(limitRaw, maxLimit)
      : defaultLimit;
  return { page, limit };
}

function paginateArray(items, page, limit) {
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / limit));
  const safePage = Math.min(page, totalPages);
  const startIndex = (safePage - 1) * limit;
  const pagedItems = items.slice(startIndex, startIndex + limit);

  return {
    items: pagedItems,
    pagination: {
      page: safePage,
      limit,
      totalItems,
      totalPages,
      hasPrev: safePage > 1,
      hasNext: safePage < totalPages
    }
  };
}

module.exports = {
  isValidEmail,
  isValidOtp,
  normalizePhone,
  isValidPhone,
  parsePagination,
  paginateArray
};
