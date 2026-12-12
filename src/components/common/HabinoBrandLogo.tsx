import React from 'react';

interface HabinoBrandLogoProps {
  className?: string;
  alt?: string;
}

export const HabinoBrandLogo: React.FC<HabinoBrandLogoProps> = ({
  className = 'h-12 w-12',
  alt = 'لوگوی هابینو'
}) => (
  <>
    <img
      src="/assets/habino-logo.png"
      alt={alt}
      className={`object-contain dark:hidden ${className}`}
    />
    <img
      src="/assets/habino-logo-dark.png"
      alt={alt}
      className={`hidden object-contain dark:block ${className}`}
    />
  </>
);

export default HabinoBrandLogo;
