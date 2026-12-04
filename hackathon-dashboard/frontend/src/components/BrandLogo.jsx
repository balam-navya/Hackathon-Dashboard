import React from 'react';

export default function BrandLogo({ variant = 'full', className = '' }) {
  if (variant === 'mark') {
    return (
      <img
        src="/assets/spheronix-mark.png"
        alt="Spheronix"
        className={className}
      />
    );
  }

  return (
    <img
      src="/assets/spheronix-logo.png"
      alt="Spheronix Technology Private Limited"
      className={className}
    />
  );
}
