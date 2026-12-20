import React from 'react';

export const PaperSkeleton: React.FC = () => {
  return (
    <div className="paper-sheet" aria-busy="true" aria-label="Loading paper">
      <div className="skeleton-line" style={{ width: '78%', height: 28, margin: '0 auto 14px' }} />
      <div className="skeleton-line" style={{ width: '52%', height: 28, margin: '0 auto 24px' }} />
      <div className="skeleton-line" style={{ width: '64%', height: 14, margin: '0 auto 14px' }} />
      <div className="skeleton-line" style={{ width: '32%', height: 14, margin: '0 auto 38px' }} />

      <div className="skeleton-line" style={{ width: 96, height: 22, marginBottom: 16 }} />
      <div className="skeleton-line" style={{ width: '100%' }} />
      <div className="skeleton-line" style={{ width: '97%' }} />
      <div className="skeleton-line" style={{ width: '99%' }} />
      <div className="skeleton-line" style={{ width: '84%', marginBottom: 28 }} />

      <div className="skeleton-line" style={{ width: 160, height: 22, marginBottom: 16 }} />
      <div className="skeleton-line" style={{ width: '100%' }} />
      <div className="skeleton-line" style={{ width: '95%' }} />
      <div className="skeleton-line" style={{ width: '98%' }} />
      <div className="skeleton-line" style={{ width: '92%' }} />
      <div className="skeleton-line" style={{ width: '76%' }} />
    </div>
  );
};
