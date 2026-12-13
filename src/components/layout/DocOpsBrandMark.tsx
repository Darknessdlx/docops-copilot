import type { ReactElement } from 'react';

export interface DocOpsBrandMarkProps {
  readonly className?: string;
}

/**
 * Emblema geométrico sobrio de DocOps Copilot (sin caja decorativa ni gradientes).
 */
export function DocOpsBrandMark({ className = 'h-6 w-6' }: DocOpsBrandMarkProps): ReactElement {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M5 3.5H14.5L19 8V20.5H5V3.5Z"
        stroke="#38BDF8"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path
        d="M14.5 3.5V8H19"
        stroke="#38BDF8"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path
        d="M8.5 12H15.5M8.5 15.5H13.5"
        stroke="#6366F1"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}
