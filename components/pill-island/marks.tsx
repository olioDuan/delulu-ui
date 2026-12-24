const C = 2 * Math.PI * 9.5;

export function Ring({ progress, smooth }: { progress: number; smooth: boolean }) {
  const fraction = Math.min(1, Math.max(0, progress));
  return (
    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" className="block overflow-visible">
      <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="3" opacity="0.25" />
      <circle
        cx="12"
        cy="12"
        r="9.5"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={C}
        strokeDashoffset={C * (1 - fraction)}
        transform="rotate(-90 12 12)"
        style={smooth ? { transition: "stroke-dashoffset 1s linear" } : undefined}
        opacity={fraction === 0 ? 0 : 1}
      />
    </svg>
  );
}

export function CloseIcon() {
  const p = { stroke: "currentColor", strokeWidth: 2.08333, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" className="block overflow-visible">
      <path d="M15 5L5 15" {...p} />
      <path d="M5 5L15 15" {...p} />
    </svg>
  );
}

export function PhoneIcon() {
  return (
    <svg aria-hidden="true" width="19" height="19" viewBox="0 0 19 19" fill="none" className="block overflow-visible">
      <path
        d="M17.4167 13.395V15.77C17.4176 15.9905 17.3724 16.2087 17.2841 16.4107C17.1957 16.6127 17.0662 16.7941 16.9037 16.9431C16.7413 17.0922 16.5495 17.2057 16.3406 17.2763C16.1317 17.3469 15.9104 17.3732 15.6908 17.3533C13.2547 17.0886 10.9147 16.2562 8.85875 14.9229C6.94595 13.7074 5.32422 12.0857 4.10875 10.1729C2.77082 8.10762 1.93819 5.7562 1.67833 3.30917C1.65855 3.09024 1.68457 2.8696 1.75473 2.66129C1.82489 2.45297 1.93766 2.26155 2.08586 2.0992C2.23405 1.93685 2.41443 1.80714 2.6155 1.71833C2.81657 1.62951 3.03394 1.58354 3.25375 1.58333H5.62875C6.01295 1.57955 6.38542 1.7156 6.67673 1.96613C6.96804 2.21666 7.15831 2.56456 7.21208 2.945C7.31233 3.70505 7.49823 4.45133 7.76625 5.16958C7.87276 5.45294 7.89582 5.76089 7.83268 6.05695C7.76954 6.353 7.62285 6.62475 7.41 6.84L6.40458 7.84542C7.53156 9.82739 9.17261 11.4684 11.1546 12.5954L12.16 11.59C12.3752 11.3772 12.647 11.2305 12.9431 11.1673C13.2391 11.1042 13.5471 11.1272 13.8304 11.2337C14.5487 11.5018 15.2949 11.6877 16.055 11.7879C16.4396 11.8422 16.7908 12.0359 17.0418 12.3322C17.2929 12.6285 17.4263 13.0067 17.4167 13.395Z"
        stroke="currentColor"
        strokeWidth="1.58333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
