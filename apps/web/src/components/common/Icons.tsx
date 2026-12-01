import React from 'react';

export interface IconProps {
  className?: string;
}

const baseProps = (className = 'h-4 w-4') => ({
  className,
  fill: 'none' as const,
  viewBox: '0 0 24 24',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  'aria-hidden': true as const,
});

export const RefreshIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
    />
  </svg>
);

export const ClockIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 6v6l4 2m6-2a10 10 0 11-20 0 10 10 0 0120 0z"
    />
  </svg>
);

export const HourglassIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M6 3h12M6 21h12M8 3v3.5a4 4 0 001.6 3.2L12 11.5l2.4-1.8A4 4 0 0016 6.5V3M8 21v-3.5a4 4 0 011.6-3.2L12 12.5l2.4 1.8a4 4 0 011.6 3.2V21"
    />
  </svg>
);

export const CheckIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
  </svg>
);

export const XIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
  </svg>
);

export const AlertTriangleIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"
    />
  </svg>
);

export const BoltIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
  </svg>
);

export const BanknoteIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M3 7a2 2 0 012-2h14a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V7zm9 8a3 3 0 100-6 3 3 0 000 6z"
    />
  </svg>
);

export const QrCodeIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M4 4h6v6H4V4zm10 0h6v6h-6V4zM4 14h6v6H4v-6zm10 0h2v2h-2v-2zm4 0h2v2h-2v-2zm-4 4h2v2h-2v-2zm4 0h2v2h-2v-2z"
    />
  </svg>
);

export const BankIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M3 10h18M5 10v8m4-8v8m6-8v8m4-8v8M3 20h18M12 4l9 4H3l9-4z"
    />
  </svg>
);

export const CalendarIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
    />
  </svg>
);

export const DownloadIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5 5-5M12 15V3"
    />
  </svg>
);

export const PlusIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14" />
  </svg>
);

export const ImageIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
    />
  </svg>
);

export const ReceiptIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M9 12h6m-6 4h6m2 5l-3-2-3 2-3-2-3 2V5a2 2 0 012-2h8a2 2 0 012 2v16z"
    />
  </svg>
);

export const CogIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 15a3 3 0 100-6 3 3 0 000 6zm7.4-2.1a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 01-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V20a2 2 0 01-4 0v-.09a1.65 1.65 0 00-1-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H4a2 2 0 010-4h.09a1.65 1.65 0 001.51-1 1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V4a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9c0 .66.39 1.26 1 1.51H20a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"
    />
  </svg>
);

export const CloudUploadIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"
    />
  </svg>
);

export const LogoutIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
    />
  </svg>
);

export const ArrowLeftIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M19 12H5m0 0l6 6m-6-6l6-6" />
  </svg>
);

export const ChartBarIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M4 19h16M7 16v-5m5 5V7m5 9v-8"
    />
  </svg>
);

export const TagIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M7 7h.01M3 11.586V5a2 2 0 012-2h6.586a2 2 0 011.414.586l7.414 7.414a2 2 0 010 2.828l-6.586 6.586a2 2 0 01-2.828 0L3.586 13A2 2 0 013 11.586z"
    />
  </svg>
);

export const UsersIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M17 20v-2a4 4 0 00-4-4H7a4 4 0 00-4 4v2m14-10a3 3 0 11-6 0 3 3 0 016 0zM21 20v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"
    />
  </svg>
);

export const CubeIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"
    />
  </svg>
);

export const GridIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M4 4h6v6H4V4zm10 0h6v6h-6V4zM4 14h6v6H4v-6zm10 0h6v6h-6v-6z"
    />
  </svg>
);

export const UserCircleIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 12a4 4 0 100-8 4 4 0 000 8zm0 2c-4.418 0-8 2.239-8 5v1h16v-1c0-2.761-3.582-5-8-5z"
    />
  </svg>
);

export const StorefrontIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M3 9l1.5-5h15L21 9M4 9v10a1 1 0 001 1h14a1 1 0 001-1V9M9 20v-6h6v6"
    />
  </svg>
);

export const MenuIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16M4 12h16M4 17h16" />
  </svg>
);

export const ChevronUpIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M6 15l6-6 6 6" />
  </svg>
);

export const ChevronDownIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
  </svg>
);

export const ChevronsUpDownIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M8 9l4-4 4 4m0 6l-4 4-4-4" />
  </svg>
);

export const SearchIcon: React.FC<IconProps> = ({ className }) => (
  <svg {...baseProps(className)}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z"
    />
  </svg>
);
