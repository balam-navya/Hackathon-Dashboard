import React from 'react';

export default function PaginationBar({
  pagination,
  onPageChange
}) {
  if (!pagination) return null;

  const page = pagination.page ?? 1;
  const limit = pagination.limit ?? 20;
  const totalItems = pagination.totalItems ?? 0;
  const totalPages = Math.max(pagination.totalPages ?? 1, 1);
  const startItem = totalItems === 0 ? 0 : (page - 1) * limit + 1;
  const endItem = Math.min(page * limit, totalItems);

  return (
    <div className="pagination-bar">
      <div className="pagination-info">
        Showing <strong>{startItem}–{endItem}</strong> of <strong>{totalItems}</strong> institutions
      </div>
      <div className="pagination-controls">
        <span className="pagination-page-pill">
          Page {page} of {totalPages}
        </span>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={!pagination.hasPrev}
          onClick={() => onPageChange(page - 1)}
        >
          Previous Page
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={!pagination.hasNext}
          onClick={() => onPageChange(page + 1)}
        >
          Next Page
        </button>
      </div>
    </div>
  );
}
