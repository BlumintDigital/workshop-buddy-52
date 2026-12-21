import { cn } from "@/lib/utils";

export function SectionHeading({ title, description, danger }: { title: string; description: string; danger?: boolean }) {
  return (
    <div className="pt-2">
      <h2 className={cn("font-sans text-base font-semibold", danger && "text-destructive")}>{title}</h2>
      <p className="text-sm text-muted-foreground">{description}</p>
    </div>
  );
}
