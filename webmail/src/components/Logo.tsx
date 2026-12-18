import { Mail } from "lucide-react";

type LogoProps = {
  compact?: boolean;
  className?: string;
};

export function SitcodeMailLogo({ compact = false, className = "" }: LogoProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <span className="flex size-8 items-center justify-center rounded-lg border border-neon/40 bg-neon/10 text-neon shadow-glow">
        <Mail className="size-4" aria-hidden />
      </span>
      {!compact && (
        <span className="font-mono text-base font-semibold tracking-tight">
          <span className="text-neon text-glow">sitcode</span>
          <span className="text-fg">.mail</span>
        </span>
      )}
    </span>
  );
}
