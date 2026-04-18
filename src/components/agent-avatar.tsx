import { cn } from "@/lib/utils";

interface AgentAvatarProps {
  agentId: string;
  size?: number;
  className?: string;
}

function getVariant(agentId: string) {
  const normalized = agentId.toLowerCase();

  if (normalized.includes("judge")) {
    return {
      bg: "from-amber-300/30 via-orange-300/10 to-transparent",
      border: "border-[rgba(255,207,102,0.24)]",
      text: "text-[var(--amber)]",
      glyph: "JD",
    };
  }

  if (normalized.includes("claude") || normalized.includes("anthropic")) {
    return {
      bg: "from-fuchsia-400/30 via-violet-400/10 to-transparent",
      border: "border-[rgba(184,102,255,0.24)]",
      text: "text-[#d8b4fe]",
      glyph: "CL",
    };
  }

  if (normalized.includes("openai") || normalized.includes("gpt")) {
    return {
      bg: "from-cyan-300/30 via-sky-300/10 to-transparent",
      border: "border-[rgba(136,197,255,0.24)]",
      text: "text-[var(--blue)]",
      glyph: "OA",
    };
  }

  if (normalized.includes("ollama") || normalized.includes("local")) {
    return {
      bg: "from-emerald-300/30 via-lime-300/10 to-transparent",
      border: "border-[rgba(124,242,154,0.24)]",
      text: "text-[var(--green)]",
      glyph: "OL",
    };
  }

  return {
    bg: "from-white/18 via-white/6 to-transparent",
    border: "border-[rgba(255,255,255,0.12)]",
    text: "text-white",
    glyph: normalized
      .split(/[^a-z0-9]+/g)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("")
      .slice(0, 2) || "AG",
  };
}

export function AgentAvatar({ agentId, size = 48, className }: AgentAvatarProps) {
  const variant = getVariant(agentId);

  return (
    <div
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden rounded-[18px] border bg-[rgba(255,255,255,0.03)] shadow-[0_14px_34px_rgba(0,0,0,0.22)]",
        variant.border,
        className,
      )}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <div className={cn("absolute inset-0 bg-gradient-to-br", variant.bg)} />
      <div className="absolute inset-[1px] rounded-[17px] border border-white/6" />
      <span className={cn("relative font-mono text-sm font-semibold tracking-[0.24em]", variant.text)}>
        {variant.glyph}
      </span>
    </div>
  );
}
