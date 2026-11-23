import type { JSX } from 'react';

export type IconName =
  | 'skip-start'
  | 'previous-bar'
  | 'play'
  | 'stop'
  | 'record'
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
  | 'check'
  | 'plus'
  | 'more'
  | 'lock'
  | 'unlock'
  | 'eye'
  | 'eye-off'
  | 'speaker'
  | 'speaker-off'
  | 'solo'
  | 'trash';

function eyeDrawing(): JSX.Element {
  return (
    <>
      <path d="M1.5 8s2.3-4.5 6.5-4.5S14.5 8 14.5 8s-2.3 4.5-6.5 4.5S1.5 8 1.5 8z" />
      <circle cx="8" cy="8" r="2" />
    </>
  );
}

function speakerBodyDrawing(): JSX.Element {
  return <path d="M2 6h2.5L9 3v10l-4.5-3H2z" />;
}

function speakerArcDrawing(): JSX.Element {
  return <path d="M11 5a4 4 0 0 1 0 6" />;
}

function offSlashDrawing(): JSX.Element {
  return <path d="m3 3 10 10" />;
}

function lockShackleDrawing(): JSX.Element {
  return <path d="M5 7V5a3 3 0 0 1 6 0v2" />;
}

function lockBodyDrawing(): JSX.Element {
  return <rect x="3" y="7" width="10" height="7" rx="1" />;
}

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
    case 'record':
      drawing = (
        <circle cx="8" cy="8" r="4.5" fill="currentColor" stroke="none" />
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
    case 'plus':
      drawing = <path d="M8 3v10M3 8h10" />;
      break;
    case 'more':
      drawing = (
        <>
          <circle cx="3.5" cy="8" r="0.8" fill="currentColor" stroke="none" />
          <circle cx="8" cy="8" r="0.8" fill="currentColor" stroke="none" />
          <circle cx="12.5" cy="8" r="0.8" fill="currentColor" stroke="none" />
        </>
      );
      break;
    case 'lock':
      drawing = (
        <>
          {lockShackleDrawing()}
          {lockBodyDrawing()}
        </>
      );
      break;
    case 'unlock':
      drawing = (
        <>
          <g transform="translate(4 -1)">{lockShackleDrawing()}</g>
          {lockBodyDrawing()}
        </>
      );
      break;
    case 'eye':
      drawing = eyeDrawing();
      break;
    case 'eye-off':
      drawing = (
        <>
          {eyeDrawing()}
          {offSlashDrawing()}
        </>
      );
      break;
    case 'speaker':
      drawing = (
        <>
          {speakerBodyDrawing()}
          {speakerArcDrawing()}
        </>
      );
      break;
    case 'speaker-off':
      drawing = (
        <>
          {speakerBodyDrawing()}
          {offSlashDrawing()}
        </>
      );
      break;
    case 'solo':
      drawing = (
        <path d="M11.5 4.8C10.9 3.7 9.6 3 8 3 6 3 4.5 4 4.5 5.5S6 7.6 8 8s3.5 1 3.5 2.5S10 13 8 13c-1.6 0-2.9-.7-3.5-1.8" />
      );
      break;
    case 'trash':
      drawing = (
        <>
          <path d="M2.5 4.5h11M6 4.5V2.8h4v1.7M4 4.5l.7 9h6.6l.7-9" />
          <path d="M6.5 6.5v5M9.5 6.5v5" />
        </>
      );
      break;
  }

  return (
    <svg
      className="icon"
      data-icon={name}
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
