export function ShuffleIcon() {
  const p = { stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none" className="block overflow-visible">
      <path d="M13.5 10.5L16.5 13.5L13.5 16.5" {...p} />
      <path d="M13.5 1.5L16.5 4.5L13.5 7.5" {...p} />
      <path
        d="M1.5 13.5H2.97975C3.46462 13.5033 3.94306 13.389 4.37411 13.167C4.80516 12.9449 5.17596 12.6217 5.45475 12.225L9.54525 5.775C9.82404 5.37829 10.1948 5.05506 10.6259 4.83301C11.0569 4.61095 11.5354 4.49669 12.0203 4.5H16.5"
        {...p}
      />
      <path d="M1.5 4.5H2.979C3.53809 4.49611 4.08715 4.64854 4.56423 4.94008C5.0413 5.23163 5.42742 5.65069 5.679 6.15" {...p} />
      <path d="M16.5 13.5H11.9692C11.4777 13.495 10.9949 13.3692 10.5633 13.1338C10.1317 12.8984 9.76461 12.5606 9.49425 12.15L9.225 11.8125" {...p} />
    </svg>
  );
}

export function LockIcon() {
  const p = { stroke: "currentColor", strokeWidth: 1.6875, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none" className="block overflow-visible">
      <path d="M3.75 8.25H14.25C15.0784 8.25 15.75 8.92157 15.75 9.75V15C15.75 15.8284 15.0784 16.5 14.25 16.5H3.75C2.92157 16.5 2.25 15.8284 2.25 15V9.75C2.25 8.92157 2.92157 8.25 3.75 8.25Z" {...p} />
      <path d="M5.25 8.25V5.25C5.25 4.25544 5.64509 3.30161 6.34835 2.59835C7.05161 1.89509 8.00544 1.5 9 1.5C9.99456 1.5 10.9484 1.89509 11.6517 2.59835C12.3549 3.30161 12.75 4.25544 12.75 5.25V8.25" {...p} />
    </svg>
  );
}
