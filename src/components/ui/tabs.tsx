import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";

import { cn } from "@/lib/utils";

const Tabs = TabsPrimitive.Root;

/**
 * `variant="pill"`: the redesign's segmented pill switch (round track on the surface colour, active
 * segment in solid foreground). The default variant is unchanged.
 */
const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List> & { variant?: "default" | "pill" }
>(({ className, variant = "default", ...props }, ref) => (
  <TabsPrimitive.List
    ref={ref}
    data-variant={variant}
    className={cn(
      "group/tabs inline-flex items-center justify-center p-1 text-muted-foreground",
      variant === "pill" ? "h-11 rounded-full bg-surface" : "h-10 rounded-md bg-muted",
      className,
    )}
    {...props}
  />
));
TabsList.displayName = TabsPrimitive.List.displayName;

const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      "inline-flex items-center justify-center whitespace-nowrap rounded-sm px-3 py-1.5 text-sm font-medium ring-offset-background transition-all data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50",
      // Pill: 36px segment whose hit area reaches into the track's padding, so the target is 44px tall.
      "group-data-[variant=pill]/tabs:relative group-data-[variant=pill]/tabs:h-9 group-data-[variant=pill]/tabs:rounded-full group-data-[variant=pill]/tabs:px-4 group-data-[variant=pill]/tabs:font-semibold group-data-[variant=pill]/tabs:after:absolute group-data-[variant=pill]/tabs:after:inset-x-0 group-data-[variant=pill]/tabs:after:-inset-y-1 group-data-[variant=pill]/tabs:data-[state=inactive]:hover:text-foreground group-data-[variant=pill]/tabs:data-[state=active]:bg-foreground group-data-[variant=pill]/tabs:data-[state=active]:text-background group-data-[variant=pill]/tabs:data-[state=active]:shadow-none",
      className,
    )}
    {...props}
  />
));
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName;

const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn(
      "mt-2 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
      className,
    )}
    {...props}
  />
));
TabsContent.displayName = TabsPrimitive.Content.displayName;

export { Tabs, TabsList, TabsTrigger, TabsContent };
