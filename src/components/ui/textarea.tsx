import { cn } from "@/lib/utils";

export function Textarea({
  className,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        "ui-control h-auto min-h-[72px] resize-y py-2 leading-relaxed",
        className
      )}
      {...props}
    />
  );
}
