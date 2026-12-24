export const SCENE_WIDTH = 368;
export const SCENE_HEIGHT = 232;

const CARD = { left: 44, top: 52, width: 280, height: 152 } as const;

function Tag({ side, children }: { side: "left" | "right"; children: string }) {
  return (
    <span
      className="absolute top-3.5 flex h-[22px] items-center rounded-full bg-[#27272A] px-2.5 font-sans text-[11px] leading-none font-medium text-white"
      style={side === "left" ? { left: 20 } : { right: 20 }}
    >
      {children}
    </span>
  );
}

export function Before() {
  return (
    <div className="absolute inset-0 bg-white" style={{ fontFamily: '"Times New Roman", Times, serif' }}>
      <div
        className="absolute flex flex-col border-[3px] border-[#1F1F1F] bg-[#FFFDE6] p-1.5 text-[#1F1F1F]"
        style={CARD}
      >
        <div className="flex items-start gap-1.5">
          <span className="size-11 shrink-0 border border-[#8A8A8A] bg-[#CFCFCF]" />
          <div className="flex min-w-0 flex-1 flex-col leading-[1.1]">
            <span className="text-[17px] font-bold text-[#1A0DAB] underline">Linen shirt</span>
            <span className="text-[13px] text-[#2E7D32]">Qty 1</span>
          </div>
          <span className="text-[17px] leading-[1.1] font-bold text-[#C8102E]">$48.00</span>
        </div>
        <span
          className="mt-auto flex h-5 w-11 items-center justify-center border border-[#8F8F8F] bg-[#E4E4E4] text-[11px] text-[#5A5A5A]"
          style={{ fontFamily: "Arial, Helvetica, sans-serif" }}
        >
          Pay
        </span>
      </div>
      <Tag side="left">Before</Tag>
    </div>
  );
}

export function After() {
  return (
    <div className="absolute inset-0 bg-white font-sans">
      <div
        className="absolute flex flex-col justify-between rounded-[16px] bg-white p-4 shadow-[0_0_0_1px_#EBEBED,0_2px_4px_rgba(9,9,11,0.04),0_8px_20px_rgba(9,9,11,0.06)]"
        style={CARD}
      >
        <div className="flex items-center gap-3">
          <span className="size-11 shrink-0 rounded-[10px] bg-[#E9E1D3]" />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-[15px] leading-5 font-medium text-[#09090B]">Linen shirt</span>
            <span className="text-[13px] leading-4 text-[#71717A]">Qty 1</span>
          </div>
          <span className="text-[15px] leading-5 font-medium text-[#09090B] tabular-nums">$48.00</span>
        </div>
        <span className="flex h-10 items-center justify-center rounded-full bg-[#09090B] text-[14px] font-medium text-white">
          Pay
        </span>
      </div>
      <Tag side="right">After</Tag>
    </div>
  );
}
