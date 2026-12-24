const stroke = { stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round" } as const;

export function MailIcon({ size = 20 }: { size?: number }) {
  const p = { ...stroke, strokeWidth: 1.58333 };
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 20 20" fill="none" className="block overflow-visible">
      <path
        d="M3.33333 3.33333H16.6667C17.5871 3.33333 18.3333 4.07953 18.3333 5V15C18.3333 15.9205 17.5871 16.6667 16.6667 16.6667H3.33333C2.41286 16.6667 1.66667 15.9205 1.66667 15V5C1.66667 4.07953 2.41286 3.33333 3.33333 3.33333Z"
        {...p}
      />
      <path
        d="M18.3333 5.83333L10.8583 10.5833C10.6011 10.7445 10.3036 10.83 10 10.83C9.6964 10.83 9.39894 10.7445 9.14167 10.5833L1.66667 5.83333"
        {...p}
      />
    </svg>
  );
}

export function PlayIcon() {
  return (
    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 15 15" fill="none" className="block overflow-visible">
      <path d="M3.75 1.875L12.5 7.5L3.75 13.125V1.875Z" {...stroke} strokeWidth={1.40625} />
    </svg>
  );
}

export function CopyIcon() {
  const p = { ...stroke, strokeWidth: 1.41667 };
  return (
    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 17 17" fill="none" className="block overflow-visible">
      <path
        d="M7.08333 5.66667H14.1667C14.9491 5.66667 15.5833 6.30093 15.5833 7.08333V14.1667C15.5833 14.9491 14.9491 15.5833 14.1667 15.5833H7.08333C6.30093 15.5833 5.66667 14.9491 5.66667 14.1667V7.08333C5.66667 6.30093 6.30093 5.66667 7.08333 5.66667Z"
        {...p}
      />
      <path
        d="M2.83333 11.3333C2.05417 11.3333 1.41667 10.6958 1.41667 9.91667V2.83333C1.41667 2.05417 2.05417 1.41667 2.83333 1.41667H9.91667C10.6958 1.41667 11.3333 2.05417 11.3333 2.83333"
        {...p}
      />
    </svg>
  );
}

export function TrashIcon() {
  const p = { ...stroke, strokeWidth: 1.41667 };
  return (
    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 17 17" fill="none" className="block overflow-visible">
      <path d="M2.125 4.25H14.875" {...p} />
      <path
        d="M13.4583 4.25V14.1667C13.4583 14.875 12.75 15.5833 12.0417 15.5833H4.95833C4.25 15.5833 3.54167 14.875 3.54167 14.1667V4.25"
        {...p}
      />
      <path
        d="M5.66667 4.25V2.83333C5.66667 2.125 6.375 1.41667 7.08333 1.41667H9.91667C10.625 1.41667 11.3333 2.125 11.3333 2.83333V4.25"
        {...p}
      />
    </svg>
  );
}

export function CheckIcon({ shown, size = 16 }: { shown: boolean; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 16 16" fill="none" className="block overflow-visible">
      <path
        d="M3.25 8.4L6.55 11.6L12.75 4.6"
        pathLength={1}
        {...stroke}
        strokeWidth={1.5}
        style={{
          strokeDasharray: 1,
          strokeDashoffset: shown ? 0 : 1,
          transition: "stroke-dashoffset 240ms cubic-bezier(0.45, 0, 0.1, 1) 60ms",
        }}
      />
    </svg>
  );
}
