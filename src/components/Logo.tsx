import React from 'react';

export const Logo: React.FC<{ alt?: string }> = ({ alt = 'Lambang Polri' }) => (
  <img
    src="/app_logo.png?v=sibinops"
    alt={alt}
    referrerPolicy="no-referrer"
    onError={(e) => {
      e.currentTarget.onerror = null;
      e.currentTarget.src = '/logo_polri.png?v=sibinops';
    }}
  />
);
