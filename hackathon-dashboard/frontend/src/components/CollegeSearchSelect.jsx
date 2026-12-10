import React, { useEffect, useMemo, useRef, useState } from 'react';

function normalizeTokenText(raw = '') {
  return String(raw || '')
    .toLowerCase()
    .replace(/['’`.]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreCollegeMatch(query, college) {
  const normQuery = normalizeTokenText(query);
  if (!normQuery) return 1;

  const nameNorm = normalizeTokenText(college.name || '');
  const codeNorm = normalizeTokenText(college.code || '');
  const districtNorm = normalizeTokenText(college.district || '');

  if (codeNorm && codeNorm === normQuery) return 1200;
  if (nameNorm === normQuery) return 1150;
  if (codeNorm && codeNorm.startsWith(normQuery)) return 980;
  if (nameNorm.startsWith(normQuery)) return 920;

  const nameWords = nameNorm ? nameNorm.split(' ') : [];
  if (nameWords.some((w) => w.startsWith(normQuery))) return 740;
  if (nameNorm.includes(normQuery)) return 520;

  const queryTokens = normQuery.split(' ').filter(Boolean);
  if (queryTokens.length === 0) return 1;

  const combined = `${codeNorm} ${nameNorm} ${districtNorm}`.trim();
  const allWords = combined.split(' ').filter(Boolean);
  let totalScore = 0;

  for (const token of queryTokens) {
    if (codeNorm.startsWith(token)) {
      totalScore += 280;
    } else if (nameWords.some((w) => w.startsWith(token))) {
      totalScore += 220;
    } else if (allWords.some((w) => w.startsWith(token))) {
      totalScore += 140;
    } else if (combined.includes(token)) {
      totalScore += 80;
    } else {
      return 0;
    }
  }

  return totalScore;
}

function formatCollegeDisplay(college) {
  if (!college) return '';
  const codePart = college.code ? `${college.code} · ` : '';
  const distPart = college.district ? ` (${college.district})` : '';
  return `${codePart}${college.name}${distPart}`;
}

/**
 * Instant letter-by-letter precision searchable institution selector with an "Others"
 * option that reveals a manual text bar without polluting the search input.
 */
export default function CollegeSearchSelect({
  id = 'collegeSearchInput',
  colleges = [],
  value = '',
  onChange,
  customValue = '',
  onCustomChange = null,
  customPlaceholder = 'Enter full college / institution name',
  customInputId = `${id}-custom`,
  allowOther = true,
  otherLabel = 'Others (College not listed — add manually)',
  allowClear = false,
  clearLabel = 'None (use college column from sheet)',
  placeholder = 'Search college or institution...',
  disabled = false,
  loading = false,
  required = false,
  variant = 'modal'
}) {
  const containerRef = useRef(null);
  const inputRef = useRef(null);
  const customInputRef = useRef(null);
  const dropdownRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);

  const selectedCollege = useMemo(
    () => colleges.find((c) => c.id === value) || null,
    [colleges, value]
  );

  // Sync display text when external value changes (and never put literal "Others" into the search box)
  useEffect(() => {
    if (open) return;
    if (value === '__OTHER__') {
      setQuery('');
    } else if (selectedCollege) {
      setQuery(formatCollegeDisplay(selectedCollege));
    } else if (!value) {
      setQuery('');
    }
  }, [value, selectedCollege, open]);

  useEffect(() => {
    if (open && dropdownRef.current && typeof dropdownRef.current.scrollIntoView === 'function') {
      dropdownRef.current.scrollIntoView({ block: 'nearest' });
    }
  }, [open]);

  const filteredMatches = useMemo(() => {
    const trimmed = query.trim();
    const isShowingSelectedLabel =
      !open || (selectedCollege && trimmed === formatCollegeDisplay(selectedCollege));

    const effectiveQuery = isShowingSelectedLabel ? '' : trimmed;
    if (!effectiveQuery) {
      return colleges.slice(0, 80);
    }

    const scored = [];
    for (const c of colleges) {
      const score = scoreCollegeMatch(effectiveQuery, c);
      if (score > 0) {
        scored.push({ college: c, score });
      }
    }
    scored.sort(
      (a, b) => b.score - a.score || (a.college.name || '').localeCompare(b.college.name || '')
    );
    return scored.slice(0, 80).map((entry) => entry.college);
  }, [colleges, query, open, selectedCollege]);

  const commitExactMatchIfAny = useRef(null);
  commitExactMatchIfAny.current = () => {
    if (value) return;
    const normQuery = normalizeTokenText(query);
    if (!normQuery) return;
    const exact = colleges.find(
      (c) =>
        normalizeTokenText(c.code || '') === normQuery ||
        normalizeTokenText(c.name || '') === normQuery
    );
    const chosen =
      exact ||
      (filteredMatches.length === 1 && normQuery.length >= 4 ? filteredMatches[0] : null);
    if (chosen) {
      onChange(chosen.id);
      if (onCustomChange) onCustomChange('');
      setQuery(formatCollegeDisplay(chosen));
    }
  };

  useEffect(() => {
    function handleOutsideClick(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        commitExactMatchIfAny.current?.();
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const optionsList = useMemo(() => {
    const items = [];
    if (allowClear) {
      items.push({ type: 'clear', key: '__CLEAR__', label: clearLabel });
    }
    for (const c of filteredMatches) {
      items.push({ type: 'college', key: c.id, college: c });
    }
    if (allowOther) {
      items.push({ type: 'other', key: '__OTHER__', label: otherLabel });
    }
    return items;
  }, [allowClear, clearLabel, filteredMatches, allowOther, otherLabel]);

  function selectOption(opt) {
    if (!opt) return;
    if (opt.type === 'clear') {
      onChange('');
      if (onCustomChange) onCustomChange('');
      setQuery('');
      setOpen(false);
      setActiveIndex(-1);
      return;
    }
    if (opt.type === 'other') {
      const rawTyped =
        query.trim() &&
        (!selectedCollege || query.trim() !== formatCollegeDisplay(selectedCollege))
          ? query.trim()
          : '';
      onChange('__OTHER__');
      if (onCustomChange && rawTyped && !customValue) {
        onCustomChange(rawTyped);
      }
      setQuery('');
      setOpen(false);
      setActiveIndex(-1);
      setTimeout(() => customInputRef.current?.focus(), 0);
      return;
    }
    onChange(opt.college.id);
    if (onCustomChange) onCustomChange('');
    setQuery(formatCollegeDisplay(opt.college));
    setOpen(false);
    setActiveIndex(-1);
  }

  function handleInputChange(e) {
    const nextText = e.target.value;
    setQuery(nextText);
    setOpen(true);
    setActiveIndex(0);
    if (value) {
      onChange('');
      if (onCustomChange) onCustomChange('');
    }
  }

  function handleClearInput(e) {
    e.stopPropagation();
    setQuery('');
    onChange('');
    if (onCustomChange) onCustomChange('');
    setOpen(true);
    setActiveIndex(-1);
    inputRef.current?.focus();
  }

  function handleKeyDown(e) {
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setOpen(true);
      setActiveIndex(0);
      e.preventDefault();
      return;
    }
    if (!open) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => Math.min(optionsList.length - 1, prev + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => Math.max(0, prev - 1));
    } else if (e.key === 'Enter') {
      if (activeIndex >= 0 && optionsList[activeIndex]) {
        e.preventDefault();
        selectOption(optionsList[activeIndex]);
      } else if (filteredMatches.length > 0) {
        e.preventDefault();
        selectOption({ type: 'college', college: filteredMatches[0] });
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  }

  const inputClass =
    variant === 'auth'
      ? 'auth-line-input college-search-input'
      : 'mgmt-input college-search-input';

  const isCustomMode = allowOther && value === '__OTHER__';

  return (
    <div className={`college-search-root college-search-variant-${variant}`} ref={containerRef}>
      <div className="college-search-input-wrap">
        <svg
          className="college-search-bar-icon"
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="8.75" cy="8.75" r="5.5" stroke="currentColor" strokeWidth="1.7" />
          <path
            d="M13 13l3.75 3.75"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </svg>
        <input
          ref={inputRef}
          id={id}
          type="search"
          className={inputClass}
          value={query}
          onChange={handleInputChange}
          onFocus={() => {
            if (disabled) return;
            setOpen(true);
            if (selectedCollege && query === formatCollegeDisplay(selectedCollege)) {
              setQuery('');
            }
          }}
          onBlur={() => {
            commitExactMatchIfAny.current?.();
          }}
          onKeyDown={handleKeyDown}
          placeholder={
            isCustomMode
              ? 'Search college to switch from custom...'
              : loading && colleges.length === 0
              ? 'Loading institutions...'
              : placeholder
          }
          disabled={disabled}
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          required={required && !value}
        />

        {(query || value) && !disabled && (
          <button
            type="button"
            className="college-search-clear-btn"
            onClick={handleClearInput}
            aria-label="Clear selected college"
            title="Clear selection"
          >
            &times;
          </button>
        )}
      </div>

      {open && !disabled && (
        <ul ref={dropdownRef} className="college-search-dropdown" role="listbox">
          {loading && colleges.length === 0 && (
            <li className="college-search-empty">
              Loading institutions...
            </li>
          )}

          {!loading && filteredMatches.length === 0 && (
            <li className="college-search-empty">
              {query.trim()
                ? `No matching college found for "${query.trim()}"`
                : 'No institutions loaded yet.'}
            </li>
          )}

          {optionsList.map((opt, idx) => {
            const isHighlighted = idx === activeIndex;
            if (opt.type === 'clear') {
              return (
                <li key={opt.key} role="option" aria-selected={value === ''}>
                  <button
                    type="button"
                    className={`college-search-option college-search-option-muted ${
                      value === '' ? 'is-selected' : ''
                    } ${isHighlighted ? 'is-active' : ''}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => selectOption(opt)}
                  >
                    <span>{opt.label}</span>
                  </button>
                </li>
              );
            }
            if (opt.type === 'other') {
              return (
                <li key={opt.key} role="option" aria-selected={value === '__OTHER__'}>
                  <button
                    type="button"
                    className={`college-search-option college-search-option-other ${
                      value === '__OTHER__' ? 'is-selected' : ''
                    } ${isHighlighted ? 'is-active' : ''}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => selectOption(opt)}
                  >
                    <span className="college-search-other-badge">+ Others</span>
                    <span>
                      {query.trim() && filteredMatches.length === 0
                        ? `Add "${query.trim()}" manually`
                        : opt.label}
                    </span>
                  </button>
                </li>
              );
            }
            const c = opt.college;
            const isSelected = value === c.id;
            return (
              <li key={opt.key} role="option" aria-selected={isSelected}>
                <button
                  type="button"
                  className={`college-search-option ${isSelected ? 'is-selected' : ''} ${
                    isHighlighted ? 'is-active' : ''
                  }`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => selectOption(opt)}
                >
                  {c.code && <code className="college-search-code">{c.code}</code>}
                  <span className="college-search-name">{c.name}</span>
                  {c.district && <span className="college-search-district">{c.district}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {isCustomMode && onCustomChange && (
        <div className="college-search-custom-wrap">
          <div className="college-search-custom-head">
            <span>Custom Institution Name *</span>
            <button
              type="button"
              className="college-search-switch-btn"
              onClick={handleClearInput}
            >
              Back to list
            </button>
          </div>
          <input
            ref={customInputRef}
            id={customInputId}
            type="text"
            className="college-search-custom-input"
            placeholder={customPlaceholder}
            value={customValue}
            onChange={(e) => onCustomChange(e.target.value)}
            maxLength={140}
            required={required}
          />
        </div>
      )}
    </div>
  );
}
