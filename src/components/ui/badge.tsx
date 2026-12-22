import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold leading-none transition-colors",
  {
    variants: {
      variant: {
        default: "border-transparent bg-brand text-brand-fg",
        secondary: "border-border bg-panel text-text-2",
        outline: "border-border-strong bg-card text-text-2",
        success: "border-success-soft bg-success-tint text-success-text",
        warning: "border-warning-soft bg-warning-tint text-warning-text",
        destructive: "border-danger-soft bg-danger-tint text-danger-text",
        info: "border-info-soft bg-info-tint text-info-text",
      },
    },
    defaultVariants: { variant: "default" },
  }
);

export function Badge({
  className,
  variant,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}
