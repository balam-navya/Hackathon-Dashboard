import { useRef } from 'react';

export default function SearchInputBox({
  id,
  value,
  onChange,
  onClear,
  onSubmit,
  placeholder = 'Search...',
  searching = false,
  ariaLabel,
  className = '',
  style
}) {
  const inputRef = useRef(null);

  function handleClear() {
    if (onClear) {
      onClear();
    } else if (onChange) {
      onChange('');
    }
    inputRef.current?.focus();
  }

  return (
    <div className={`pro-search-box ${className}`.trim()} style={style}>
      <svg className="pro-search-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <circle cx="9" cy="9" r="6" stroke="currentColor" strokeWidth="1.7" />
        <path
          d="M13.5 13.5L17 17"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
      </svg>

      <input
        ref={inputRef}
        id={id}
        type="text"
        className="pro-input pro-input-with-actions"
        placeholder={placeholder}
        aria-label={ariaLabel || placeholder}
        value={value}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => onChange && onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && value) {
            e.preventDefault();
            handleClear();
          } else if (e.key === 'Enter' && onSubmit) {
            e.preventDefault();
            onSubmit();
          }
        }}
      />

      <div className="pro-search-actions">
        {searching && <span className="pro-search-spinner" aria-hidden="true" />}
        {value && (
          <button
            type="button"
            className="pro-clear-btn"
            onClick={handleClear}
            aria-label="Clear search"
            title="Clear search (Esc)"
          >
            &times;
          </button>
        )}
      </div>
    </div>
  );
}
