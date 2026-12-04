import React from 'react';

export default function RankBadge({ rank }) {
  const isTopThree = Number(rank) <= 3;
  return (
    <span className={`rank-badge ${isTopThree ? 'rank-badge-top' : ''}`}>
      Rank {rank}
    </span>
  );
}
