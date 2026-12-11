import React from 'react';

interface HabinoBrandLogoProps {
  className?: string;
  alt?: string;
}

export const HabinoBrandLogo: React.FC<HabinoBrandLogoProps> = ({
  className = 'h-9 w-9',
  alt = 'لوگوی هابینو'
}) => (
  <img
    src="/habino-desktop-logo-transparent.png"
    alt={alt}
    className={`object-contain ${className}`}
  />
);

export default HabinoBrandLogo;
