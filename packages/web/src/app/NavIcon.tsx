import type { NavIconId } from './navigation.js';

interface Props {
  readonly name: NavIconId;
  readonly className?: string;
}

export function NavIcon({ name, className }: Props) {
  const common = {
    className,
    width: 15,
    height: 15,
    viewBox: '0 0 18 18',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.45,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
  };

  switch (name) {
    case 'compass':
      return (
        <svg {...common}>
          <circle cx="9" cy="9" r="7" />
          <polygon points="11.8,6.2 7.6,7.6 6.2,11.8 10.4,10.4" />
        </svg>
      );
    case 'book':
      return (
        <svg {...common}>
          <path d="M3.5 4.2A2.2 2.2 0 0 1 5.7 2H15v13H5.7a2.2 2.2 0 0 0-2.2 2V4.2Z" />
          <path d="M3.5 14.8A2.2 2.2 0 0 1 5.7 13H15" />
        </svg>
      );
    case 'extract':
      return (
        <svg {...common}>
          <circle cx="4.5" cy="4.5" r="2" />
          <circle cx="13.5" cy="5.5" r="2" />
          <circle cx="9" cy="13.5" r="2" />
          <path d="M6.3 5.2 11.5 5.4M5.6 6.2 7.9 11.8M12.4 7.2 10.1 11.8" />
        </svg>
      );
    case 'spark':
      return (
        <svg {...common}>
          <path d="M9 2.2 10.7 7.3 15.8 9 10.7 10.7 9 15.8 7.3 10.7 2.2 9 7.3 7.3 9 2.2Z" />
        </svg>
      );
    case 'outline':
      return (
        <svg {...common}>
          <path d="M3 4.5h12M3 9h8.5M3 13.5h10.5" />
          <circle cx="14" cy="9" r="1.4" />
        </svg>
      );
    case 'aperture':
      return (
        <svg {...common}>
          <circle cx="9" cy="9" r="6.8" />
          <path d="M9 2.2 11.4 8.5M14.9 5.6 9.5 8.8M14.9 12.4 8.5 9.8M9 15.8 6.6 9.5M3.1 12.4 8.5 9.2M3.1 5.6 9.5 8.2" />
        </svg>
      );
    case 'scroll':
      return (
        <svg {...common}>
          <path d="M5 2.8h9.2a1.3 1.3 0 0 1 1.3 1.3v9.8a1.8 1.8 0 0 1-1.8 1.8H4.2a1.7 1.7 0 0 1-1.7-1.7v-1.2h9.5" />
          <path d="M5 2.8A1.8 1.8 0 0 0 3.2 4.6v8.2M6.5 6.3h6M6.5 9.3h4.5" />
        </svg>
      );
    case 'dialogue':
      return (
        <svg {...common}>
          <path d="M3 4.2A1.7 1.7 0 0 1 4.7 2.5h8.6A1.7 1.7 0 0 1 15 4.2v6.6a1.7 1.7 0 0 1-1.7 1.7H7.2L3.5 15.5v-3H4.7A1.7 1.7 0 0 1 3 10.8V4.2Z" />
          <path d="M6.2 6.5h5.6M6.2 9.2h3.8" />
        </svg>
      );
    case 'compare':
      return (
        <svg {...common}>
          <rect x="2.5" y="3" width="5.2" height="12" rx="1" />
          <rect x="10.3" y="3" width="5.2" height="12" rx="1" />
          <path d="M7.7 7h2.6M10.3 11H7.7" />
        </svg>
      );
    case 'shield':
      return (
        <svg {...common}>
          <path d="M9 2.3 14.8 4.6v4.3c0 3.4-2.4 5.8-5.8 6.9-3.4-1.1-5.8-3.5-5.8-6.9V4.6L9 2.3Z" />
          <path d="m6.6 9.1 1.7 1.7 3.4-3.6" />
        </svg>
      );
    case 'crew':
      return (
        <svg {...common}>
          <circle cx="6.8" cy="6.2" r="2.3" />
          <path d="M2.6 14.5a4.2 4.2 0 0 1 8.4 0" />
          <circle cx="12.6" cy="7.2" r="1.8" />
          <path d="M12.2 14.5h3.2a3 3 0 0 0-2.6-3.1" />
        </svg>
      );
    case 'anchor':
      return (
        <svg {...common}>
          <circle cx="9" cy="4.4" r="1.7" />
          <path d="M9 6.1v9.4M5.8 8.7h6.4M4 11.4a5 5 0 0 0 10 0" />
        </svg>
      );
    case 'clapper':
      return (
        <svg {...common}>
          <rect x="2.5" y="7" width="13" height="8.5" rx="1.2" />
          <path d="M2.5 7 4.4 3.4l10.6-1 0.5 3.3L2.5 7ZM6.5 3.2l1.2 3.3M11 2.8l1.2 3.3" />
        </svg>
      );
    case 'radar':
      return (
        <svg {...common}>
          <circle cx="9" cy="9" r="6.8" />
          <circle cx="9" cy="9" r="3.4" />
          <path d="M9 9 13.7 4.3" />
        </svg>
      );
    case 'review':
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="5" />
          <path d="m11.8 11.8 3.6 3.6M6.2 8h3.6" />
        </svg>
      );
  }
}
