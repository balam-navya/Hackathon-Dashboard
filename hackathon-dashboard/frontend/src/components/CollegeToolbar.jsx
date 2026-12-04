import React, { useEffect, useRef, useState } from 'react';

export const AP_DISTRICTS_29 = [
  'Alluri Sitharama Raju',
  'Anakapalli',
  'Ananthapuramu',
  'Annamayya',
  'Bapatla',
  'Chittoor',
  'Dr. B.R. Ambedkar Konaseema',
  'East Godavari',
  'Eluru',
  'Guntur',
  'Kakinada',
  'Krishna',
  'Kurnool',
  'Madanapalle',
  'Markapuram',
  'Nandyal',
  'NTR',
  'Palnadu',
  'Parvathipuram Manyam',
  'Polavaram',
  'Prakasam',
  'Sri Potti Sriramulu Nellore',
  'Sri Sathya Sai',
  'Srikakulam',
  'Tirupati',
  'Visakhapatnam',
  'Vizianagaram',
  'West Godavari',
  'YSR Kadapa'
];

const PERFORMANCE_OPTIONS = [
  { key: 'all', label: 'All' },
  { key: 'high', label: 'High' },
  { key: 'on_track', label: 'On Track' },
  { key: 'low', label: 'Low' },
  { key: 'zero', label: 'Zero' }
];

export const SORT_PRESETS = [
  {
    key: 'rank:asc',
    label: 'Rank (Top First)',
    shortLabel: 'Rank',
    direction: 'Top First',
    sortBy: 'rank',
    sortOrder: 'asc'
  },
  {
    key: 'totalRegistrations:desc',
    label: 'Completed Registrations (High to Low)',
    shortLabel: 'Completed Regs',
    direction: 'High → Low',
    sortBy: 'totalRegistrations',
    sortOrder: 'desc'
  },
  {
    key: 'totalRegistrations:asc',
    label: 'Completed Registrations (Low to High)',
    shortLabel: 'Completed Regs',
    direction: 'Low → High',
    sortBy: 'totalRegistrations',
    sortOrder: 'asc'
  },
  {
    key: 'completionRate:desc',
    label: 'Rate (%) (High to Low)',
    shortLabel: 'Rate (%)',
    direction: 'High → Low',
    sortBy: 'completionRate',
    sortOrder: 'desc'
  },
  {
    key: 'completionRate:asc',
    label: 'Rate (%) (Low to High)',
    shortLabel: 'Rate (%)',
    direction: 'Low → High',
    sortBy: 'completionRate',
    sortOrder: 'asc'
  },
  {
    key: 'collegeName:asc',
    label: 'College Name (A to Z)',
    shortLabel: 'College Name',
    direction: 'A → Z',
    sortBy: 'collegeName',
    sortOrder: 'asc'
  }
];

export default function CollegeToolbar({
  inputId = 'collegeSearchInput',
  searchInput,
  onSearchChange,
  districtFilter = '',
  onDistrictChange = () => {},
  availableDistricts = AP_DISTRICTS_29,
  districtCounts = {},
  performanceFilter = 'all',
  onPerformanceChange = () => {},
  performanceCounts = {},
  sortBy,
  sortOrder,
  onSortPresetChange,
  onReset,
  totalCount = null
}) {
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [districtMenuOpen, setDistrictMenuOpen] = useState(false);
  const [perfMenuOpen, setPerfMenuOpen] = useState(false);
  const sortDropdownRef = useRef(null);
  const districtDropdownRef = useRef(null);
  const perfDropdownRef = useRef(null);

  const baseDistricts =
    Array.isArray(availableDistricts) && availableDistricts.length > 0
      ? availableDistricts
      : AP_DISTRICTS_29;
  const districts = baseDistricts.includes('Unknown')
    ? baseDistricts
    : [...baseDistricts, 'Unknown'];

  const currentKey = `${sortBy}:${sortOrder}`;
  const currentPreset =
    SORT_PRESETS.find((p) => p.key === currentKey) || SORT_PRESETS[0];
  const currentPerf =
    PERFORMANCE_OPTIONS.find((p) => p.key === performanceFilter) || PERFORMANCE_OPTIONS[0];

  const isFiltered = Boolean(
    searchInput ||
      districtFilter ||
      (performanceFilter && performanceFilter !== 'all') ||
      sortBy !== 'rank' ||
      sortOrder !== 'asc'
  );

  useEffect(() => {
    function handleOutsideClick(e) {
      if (sortDropdownRef.current && !sortDropdownRef.current.contains(e.target)) {
        setSortMenuOpen(false);
      }
      if (districtDropdownRef.current && !districtDropdownRef.current.contains(e.target)) {
        setDistrictMenuOpen(false);
      }
      if (perfDropdownRef.current && !perfDropdownRef.current.contains(e.target)) {
        setPerfMenuOpen(false);
      }
    }
    function handleEscape(e) {
      if (e.key === 'Escape') {
        setSortMenuOpen(false);
        setDistrictMenuOpen(false);
        setPerfMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  return (
    <div className="pro-toolbar-panel">
      <div className="pro-toolbar-row pro-toolbar-row-5">
        <div className="pro-search-group">
          <label htmlFor={inputId} className="field-label">
            Search Colleges
          </label>
          <div className="pro-search-box">
            <svg
              className="pro-search-icon"
              viewBox="0 0 20 20"
              fill="none"
              aria-hidden="true"
            >
              <circle cx="9" cy="9" r="6" stroke="currentColor" strokeWidth="1.7" />
              <path
                d="M13.5 13.5L17 17"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
              />
            </svg>
            <input
              id={inputId}
              type="text"
              className="pro-input"
              placeholder="Search college name, code, or location"
              value={searchInput}
              onChange={(e) => onSearchChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && searchInput) {
                  onSearchChange('');
                }
              }}
            />
            {searchInput && (
              <button
                type="button"
                className="pro-clear-btn"
                onClick={() => onSearchChange('')}
                aria-label="Clear search"
                title="Clear search (Esc)"
              >
                &times;
              </button>
            )}
          </div>
        </div>

        <div className="pro-control-group" ref={districtDropdownRef}>
          <span className="field-label" id={`${inputId}-location-label`}>
            Locations
          </span>
          <div className="pro-dropdown">
            <button
              type="button"
              className={`pro-dropdown-trigger ${districtMenuOpen ? 'open' : ''}`}
              aria-haspopup="listbox"
              aria-expanded={districtMenuOpen}
              aria-labelledby={`${inputId}-location-label`}
              onClick={() => {
                setDistrictMenuOpen((prev) => !prev);
                setPerfMenuOpen(false);
                setSortMenuOpen(false);
              }}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {districtFilter ? districtFilter : 'All'}
              </span>
              <svg
                className={`pro-dropdown-chevron ${districtMenuOpen ? 'rotated' : ''}`}
                viewBox="0 0 20 20"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M5 7.5L10 12.5L15 7.5"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>

            {districtMenuOpen && (
              <ul className="pro-dropdown-menu" role="listbox">
                <li role="option" aria-selected={!districtFilter}>
                  <button
                    type="button"
                    className={`pro-dropdown-option ${!districtFilter ? 'selected' : ''}`}
                    onClick={() => {
                      onDistrictChange('');
                      setDistrictMenuOpen(false);
                    }}
                  >
                    <span>All</span>
                    {totalCount !== null && (
                      <span className="pro-dropdown-count">{totalCount}</span>
                    )}
                  </button>
                </li>
                {districts.map((dist) => {
                  const selected = districtFilter.toLowerCase() === dist.toLowerCase();
                  const distCount = districtCounts?.[dist];
                  return (
                    <li key={dist} role="option" aria-selected={selected}>
                      <button
                        type="button"
                        className={`pro-dropdown-option ${selected ? 'selected' : ''}`}
                        onClick={() => {
                          onDistrictChange(dist);
                          setDistrictMenuOpen(false);
                        }}
                      >
                        <span>{dist}</span>
                        {distCount !== undefined && (
                          <span className="pro-dropdown-count">{distCount}</span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        <div className="pro-control-group" ref={perfDropdownRef}>
          <span className="field-label" id={`${inputId}-perf-label`}>
            Performance
          </span>
          <div className="pro-dropdown">
            <button
              type="button"
              className={`pro-dropdown-trigger ${perfMenuOpen ? 'open' : ''}`}
              aria-haspopup="listbox"
              aria-expanded={perfMenuOpen}
              aria-labelledby={`${inputId}-perf-label`}
              onClick={() => {
                setPerfMenuOpen((prev) => !prev);
                setDistrictMenuOpen(false);
                setSortMenuOpen(false);
              }}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {currentPerf.label}
              </span>
              <svg
                className={`pro-dropdown-chevron ${perfMenuOpen ? 'rotated' : ''}`}
                viewBox="0 0 20 20"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M5 7.5L10 12.5L15 7.5"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>

            {perfMenuOpen && (
              <ul className="pro-dropdown-menu" role="listbox">
                {PERFORMANCE_OPTIONS.map((perf) => {
                  const selected = perf.key === performanceFilter;
                  const count =
                    perf.key === 'all' ? totalCount : performanceCounts?.[perf.key];
                  return (
                    <li key={perf.key} role="option" aria-selected={selected}>
                      <button
                        type="button"
                        className={`pro-dropdown-option ${selected ? 'selected' : ''}`}
                        onClick={() => {
                          onPerformanceChange(perf.key);
                          setPerfMenuOpen(false);
                        }}
                      >
                        <span>{perf.label}</span>
                        {count !== undefined && count !== null && (
                          <span className="pro-dropdown-count">{count}</span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        <div className="pro-control-group" ref={sortDropdownRef}>
          <span className="field-label" id={`${inputId}-sort-label`}>
            Sort By
          </span>
          <div className="pro-dropdown">
            <button
              type="button"
              className={`pro-dropdown-trigger ${sortMenuOpen ? 'open' : ''}`}
              aria-haspopup="listbox"
              aria-expanded={sortMenuOpen}
              aria-labelledby={`${inputId}-sort-label`}
              onClick={() => {
                setSortMenuOpen((prev) => !prev);
                setDistrictMenuOpen(false);
                setPerfMenuOpen(false);
              }}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {currentPreset.label}
              </span>
              <svg
                className={`pro-dropdown-chevron ${sortMenuOpen ? 'rotated' : ''}`}
                viewBox="0 0 20 20"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M5 7.5L10 12.5L15 7.5"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>

            {sortMenuOpen && (
              <ul className="pro-dropdown-menu pro-dropdown-menu-sort" role="listbox">
                {SORT_PRESETS.map((preset) => {
                  const selected = preset.key === currentPreset.key;
                  return (
                    <li key={preset.key} role="option" aria-selected={selected}>
                      <button
                        type="button"
                        className={`pro-dropdown-option pro-sort-option ${selected ? 'selected' : ''}`}
                        onClick={() => {
                          onSortPresetChange(preset.sortBy, preset.sortOrder);
                          setSortMenuOpen(false);
                        }}
                      >
                        <span className="pro-sort-option-label">{preset.shortLabel}</span>
                        <span className="pro-sort-option-meta">
                          <span className="pro-sort-dir-pill">{preset.direction}</span>
                          {selected && (
                            <svg
                              className="pro-dropdown-check"
                              viewBox="0 0 20 20"
                              fill="none"
                              aria-hidden="true"
                            >
                              <path
                                d="M5 10.5L8.5 14L15 7"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        <div className="pro-reset-group">
          <button
            type="button"
            className="btn btn-secondary pro-reset-btn"
            disabled={!isFiltered}
            onClick={() => {
              setSortMenuOpen(false);
              setDistrictMenuOpen(false);
              setPerfMenuOpen(false);
              onReset();
            }}
          >
            Reset
          </button>
        </div>
      </div>
    </div>
  );
}
