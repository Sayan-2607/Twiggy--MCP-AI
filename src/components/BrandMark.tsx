export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="32" height="32" rx="8" fill="#172033" stroke="rgba(124,58,237,0.55)" strokeWidth="1.2" />
      <path
        d="M8.5 21.5C8.5 16.5 12 13 16 13C20 13 23.5 16.5 23.5 21.5H8.5Z"
        stroke="#A78BFA"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M6.5 21.5H25.5" stroke="#F1F5F9" strokeWidth="1.8" strokeLinecap="round" />
      <path
        d="M16 6.5L17.2 9.3L20 10.5L17.2 11.7L16 14.5L14.8 11.7L12 10.5L14.8 9.3L16 6.5Z"
        fill="#7C3AED"
      />
    </svg>
  );
}
