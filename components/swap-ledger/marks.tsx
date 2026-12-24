import { cn } from "@/lib/cn";

export function EurMark({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn("flex size-[26px] shrink-0 items-center justify-center rounded-full bg-dl-inverse text-[14px] font-semibold leading-none text-dl-ink-inverse", className)}>
      €
    </span>
  );
}

export function GbpMark({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn("flex size-[26px] shrink-0 items-center justify-center rounded-full border-[1.5px] border-dl-ink-primary bg-dl-canvas text-[13px] font-semibold leading-none text-dl-ink-primary", className)}>
      £
    </span>
  );
}
