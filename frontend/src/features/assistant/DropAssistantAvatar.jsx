export default function DropAssistantAvatar({ className = '', size = 44 }) {
  return (
    <svg
      className={`drop-assistant-avatar ${className}`.trim()}
      width={size}
      height={size}
      viewBox="0 0 72 72"
      role="img"
      aria-label="Gotinha guia do acolheSUS"
    >
      <defs>
        <linearGradient id="assistant-drop-fill" x1="13" y1="8" x2="58" y2="65" gradientUnits="userSpaceOnUse">
          <stop stopColor="#B8F5FA" />
          <stop offset=".42" stopColor="#44C2D9" />
          <stop offset="1" stopColor="#087DA5" />
        </linearGradient>
        <linearGradient id="assistant-coat-fill" x1="18" y1="34" x2="54" y2="67" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#CDEAF0" />
        </linearGradient>
        <filter id="assistant-drop-shadow" x="1" y="1" width="70" height="70" colorInterpolationFilters="sRGB">
          <feDropShadow dx="0" dy="3" stdDeviation="3" floodColor="#07516E" floodOpacity=".24" />
        </filter>
      </defs>
      <g filter="url(#assistant-drop-shadow)">
        <path d="M36 5C29 17 13 31 13 44c0 14 9 23 23 23s23-9 23-23C59 31 43 17 36 5Z" fill="url(#assistant-drop-fill)" stroke="#FFFFFF" strokeOpacity=".78" strokeWidth="1.8" />
        <path d="M21 46c5-5 10-7 15-7s10 2 15 7l-3 15H24l-3-15Z" fill="url(#assistant-coat-fill)" stroke="#FFFFFF" strokeWidth="1.4" />
        <path d="m29 41 7 7 7-7M36 48v12" fill="none" stroke="#A9CFDA" strokeWidth="1.7" strokeLinecap="round" />
        <ellipse cx="29" cy="31" rx="2" ry="3" fill="#123C58" />
        <ellipse cx="43" cy="31" rx="2" ry="3" fill="#123C58" />
        <path d="M31 37c3 3 7 3 10 0" fill="none" stroke="#123C58" strokeWidth="2" strokeLinecap="round" />
        <path d="M22 16c-3 5-5 10-5 15" fill="none" stroke="#FFFFFF" strokeOpacity=".7" strokeWidth="3" strokeLinecap="round" />
        <circle cx="25" cy="36" r="2.4" fill="#F49B9D" opacity=".65" />
        <circle cx="47" cy="36" r="2.4" fill="#F49B9D" opacity=".65" />
      </g>
    </svg>
  );
}
