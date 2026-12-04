import React from 'react';

export default function BreakdownBars({ items = [] }) {
  if (!items.length) {
    return <div className="empty-state">No distribution records available.</div>;
  }

  const maxCount = Math.max(...items.map((i) => i.count), 1);

  return (
    <div className="breakdown-list">
      {items.map((item) => {
        const widthPct = Math.round((item.count / maxCount) * 100);
        return (
          <div key={item.label} className="breakdown-item">
            <div className="breakdown-item-head">
              <span>{item.label}</span>
              <span>{item.count}</span>
            </div>
            <div className="breakdown-track">
              <div className="breakdown-fill" style={{ width: `${widthPct}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
