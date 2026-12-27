import { cn } from "@/lib/cn";

export function EurMark({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn("flex size-[26px] shrink-0 items-center justify-center rounded-full bg-dl-blue text-[14px] font-semibold leading-none text-white", className)}>
      €
    </span>
  );
}

export function GbpMark({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn("flex size-[26px] shrink-0 items-center justify-center rounded-full bg-dl-violet text-[14px] font-semibold leading-none text-white", className)}>
      £
    </span>
  );
}
