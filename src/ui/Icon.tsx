import type { JSX } from 'react';

export type IconName =
  | 'skip-start'
  | 'previous-bar'
  | 'play'
  | 'stop'
  | 'next-bar'
  | 'skip-end'
  | 'loop'
  | 'metronome'
  | 'undo'
  | 'redo'
  | 'magnet'
  | 'zoom-in'
  | 'zoom-out'
  | 'chevron-left'
  | 'chevron-right'
  | 'chevron-up'
  | 'chevron-down'
  | 'check';

export function Icon({ name }: Readonly<{ name: IconName }>): JSX.Element {
  let drawing: JSX.Element;
  switch (name) {
    case 'skip-start':
      drawing = (
        <>
          <path d="M4 3v10" />
          <path d="M12 3 5 8l7 5z" fill="currentColor" stroke="none" />
        </>
      );
      break;
    case 'previous-bar':
      drawing = (
        <>
          <path d="M8 3 2 8l6 5z" fill="currentColor" stroke="none" />
          <path d="m14 3-6 5 6 5z" fill="currentColor" stroke="none" />
        </>
      );
      break;
    case 'play':
      drawing = <path d="m4 3 9 5-9 5z" fill="currentColor" stroke="none" />;
      break;
    case 'stop':
      drawing = (
        <rect
          x="4"
          y="4"
          width="8"
          height="8"
          rx="1"
          fill="currentColor"
          stroke="none"
        />
      );
      break;
    case 'next-bar':
      drawing = (
        <>
          <path d="m2 3 6 5-6 5z" fill="currentColor" stroke="none" />
          <path d="m8 3 6 5-6 5z" fill="currentColor" stroke="none" />
        </>
      );
      break;
    case 'skip-end':
      drawing = (
        <>
          <path d="M12 3v10" />
          <path d="m4 3 7 5-7 5z" fill="currentColor" stroke="none" />
        </>
      );
      break;
    case 'loop':
      drawing = (
        <>
          <path d="M3 6V4a1 1 0 0 1 1-1h8" />
          <path d="m10 1 2 2-2 2" />
          <path d="M13 10v2a1 1 0 0 1-1 1H4" />
          <path d="m6 15-2-2 2-2" />
        </>
      );
      break;
    case 'metronome':
      drawing = (
        <>
          <path d="M4.5 14h7L9.5 2h-3z" />
          <path d="m8 11 3-5" />
          <circle cx="8" cy="11" r="0.7" fill="currentColor" stroke="none" />
        </>
      );
      break;
    case 'undo':
      drawing = (
        <>
          <path d="m5 3-3 3 3 3" />
          <path d="M3 6h6a4 4 0 0 1 4 4v3" />
        </>
      );
      break;
    case 'redo':
      drawing = (
        <g transform="translate(16 0) scale(-1 1)">
          <path d="m5 3-3 3 3 3" />
          <path d="M3 6h6a4 4 0 0 1 4 4v3" />
        </g>
      );
      break;
    case 'magnet':
      drawing = (
        <>
          <path d="M4 11V7a4 4 0 0 1 8 0v4" />
          <circle cx="4" cy="13.5" r="0.8" fill="currentColor" stroke="none" />
          <circle cx="12" cy="13.5" r="0.8" fill="currentColor" stroke="none" />
        </>
      );
      break;
    case 'zoom-in':
      drawing = (
        <>
          <circle cx="6.5" cy="6.5" r="4.5" />
          <path d="m10 10 4 4M6.5 4.5v4M4.5 6.5h4" />
        </>
      );
      break;
    case 'zoom-out':
      drawing = (
        <>
          <circle cx="6.5" cy="6.5" r="4.5" />
          <path d="m10 10 4 4M4.5 6.5h4" />
        </>
      );
      break;
    case 'chevron-left':
      drawing = <path d="m10 3-5 5 5 5" />;
      break;
    case 'chevron-right':
      drawing = <path d="m6 3 5 5-5 5" />;
      break;
    case 'chevron-up':
      drawing = <path d="m3 10 5-5 5 5" />;
      break;
    case 'chevron-down':
      drawing = <path d="m3 6 5 5 5-5" />;
      break;
    case 'check':
      drawing = <path d="m3 8.5 3.5 3.5L13 4" />;
      break;
  }

  return (
    <svg
      className="icon"
      viewBox="0 0 16 16"
      width="16"
      height="16"
      aria-hidden="true"
      focusable="false"
      stroke="currentColor"
      fill="none"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {drawing}
    </svg>
  );
}
