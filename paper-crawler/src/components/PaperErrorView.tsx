import React from 'react';

interface PaperErrorViewProps {
  title: string;
  message: string;
  canRetry: boolean;
  onBack: () => void;
  onRetry: () => void;
}

export const PaperErrorView: React.FC<PaperErrorViewProps> = ({
  title,
  message,
  canRetry,
  onBack,
  onRetry,
}) => {
  return (
    <div className="error-card" role="alert">
      <h2>{title}</h2>
      <p>{message}</p>
      <div className="error-actions">
        <button type="button" className="error-btn" onClick={onBack}>
          Back
        </button>
        {canRetry && (
          <button type="button" className="error-btn primary" onClick={onRetry}>
            Try again
          </button>
        )}
      </div>
    </div>
  );
};
