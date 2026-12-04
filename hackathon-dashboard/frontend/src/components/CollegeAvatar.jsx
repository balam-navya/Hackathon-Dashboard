import React, { useEffect, useState } from 'react';

const PALETTES = [
  { bg: '#EEF2FF', accent: '#4F46E5', secondary: '#C7D2FE' },
  { bg: '#ECFDF5', accent: '#059669', secondary: '#A7F3D0' },
  { bg: '#FFF7ED', accent: '#EA580C', secondary: '#FED7AA' },
  { bg: '#F0F9FF', accent: '#0284C7', secondary: '#BAE6FD' },
  { bg: '#FDF2F8', accent: '#DB2777', secondary: '#FBCFE8' },
  { bg: '#F5F3FF', accent: '#7C3AED', secondary: '#DDD6FE' }
];

function getPaletteIndex(key) {
  const str = String(key || 'COL');
  let sum = 0;
  for (let i = 0; i < str.length; i += 1) {
    sum += str.charCodeAt(i);
  }
  return sum % PALETTES.length;
}

/**
 * Renders a college's custom icon (when `logoUrl` / `iconUrl` is provided)
 * and falls back to a crisp campus crest emblem for dummy/default institutions.
 */
export default function CollegeAvatar({
  college = null,
  size = 44,
  shape = 'circle',
  badgeTone = null,
  className = ''
}) {
  const [imgFailed, setImgFailed] = useState(false);

  const label = college?.shortName || college?.collegeName || college?.name || 'College';
  const customUrl = college?.logoUrl || college?.iconUrl || '';
  useEffect(() => {
    setImgFailed(false);
  }, [customUrl]);
  const showCustomImage = Boolean(customUrl) && !imgFailed;
  const palette = PALETTES[getPaletteIndex(college?.code || college?.collegeId || label)];

  return (
    <div
      className={`college-avatar-wrap shape-${shape} ${className}`.trim()}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <div
        className={`college-avatar-inner shape-${shape}`}
        style={{ backgroundColor: palette.bg, borderColor: palette.secondary }}
      >
        {showCustomImage ? (
          <img
            src={customUrl}
            alt={`${label} icon`}
            className="college-avatar-img"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <svg viewBox="0 0 36 36" className="college-avatar-svg" fill="none">
            <rect x="4" y="4" width="28" height="28" rx="9" fill={palette.secondary} opacity="0.45" />
            <path
              d="M18 8.5L27 13L18 17.5L9 13L18 8.5Z"
              fill={palette.accent}
            />
            <path
              d="M12.5 16.5V22.5C12.5 24 15 25.5 18 25.5C21 25.5 23.5 24 23.5 22.5V16.5L18 19.25L12.5 16.5Z"
              fill={palette.accent}
              opacity="0.82"
            />
            <path
              d="M26 14.2V20.2"
              stroke={palette.accent}
              strokeWidth="1.8"
              strokeLinecap="round"
            />
            <circle cx="26" cy="21.4" r="1.4" fill={palette.accent} />
          </svg>
        )}
      </div>

      {badgeTone && (
        <span className={`college-avatar-badge tone-${badgeTone}`}>
          <svg viewBox="0 0 12 12" fill="none" className="college-avatar-badge-svg">
            <circle cx="6" cy="6" r="2.5" fill="currentColor" />
          </svg>
        </span>
      )}
    </div>
  );
}
