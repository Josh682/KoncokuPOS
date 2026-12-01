import React from 'react';
import logoTkkUrl from '../../assets/LogoTKK.png';
import logoTkkWhiteUrl from '../../assets/LogoTKK_white.png';

export interface BrandLogoProps {
  className?: string;
  alt?: string;
  variant?: 'green' | 'white';
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  className = 'h-9 w-auto object-contain',
  alt = 'Toko Kopi Koncoku',
  variant = 'green',
}) => (
  <img
    src={variant === 'white' ? logoTkkWhiteUrl : logoTkkUrl}
    alt={alt}
    className={className}
  />
);
