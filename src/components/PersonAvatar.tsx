import { initials } from "@/lib/profileNames";
import { cn } from "@/lib/utils";

const SIZE = {
  sm: "h-6 w-6 text-xs",
  md: "h-7 w-7 text-xs",
  lg: "h-10 w-10 text-sm",
} as const;

interface PersonAvatarProps {
  name: string | null | undefined;
  size?: keyof typeof SIZE;
  title?: string;
  className?: string;
}

/** Initials in a soft primary circle; a dashed empty circle means nobody is assigned. */
export function PersonAvatar({ name, size = "md", title, className }: PersonAvatarProps) {
  return (
    <span
      aria-hidden
      title={title}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full font-semibold",
        SIZE[size],
        name ? "bg-primary-soft text-primary" : "border-[1.5px] border-dashed border-muted-foreground/50 text-muted-foreground",
        className,
      )}
    >
      {name ? initials(name) : "?"}
    </span>
  );
}
