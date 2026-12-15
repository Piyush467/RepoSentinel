import * as React from "react";
import { cn } from "@/lib/utils";

const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, ...props }, ref) => (
    <select
      ref={ref}
      className={cn(
        "h-10 max-w-full cursor-pointer rounded-[10px] border border-input bg-card px-3 text-[13px] font-medium focus-visible:border-primary",
        className,
      )}
      {...props}
    />
  ),
);
Select.displayName = "Select";

export { Select };
