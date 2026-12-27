import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { Slot } from "radix-ui"

const badgeVariants = cva(
  "group/badge inline-flex h-[20px] w-fit shrink-0 items-center justify-center gap-[4px] overflow-hidden rounded-tags border-0 px-[8px] py-[2px] text-xs font-semibold tracking-nav whitespace-nowrap transition-colors focus-visible:border-ring has-data-[icon=inline-end]:pr-[6px] has-data-[icon=inline-start]:pl-[6px] aria-invalid:border-destructive [&>svg]:pointer-events-none [&>svg]:size-[12px]!",
  {
    variants: {
      variant: {
        default: "bg-transparent text-foreground [a]:hover:text-accent-foreground",
        secondary:
          "bg-secondary text-secondary-foreground [a]:hover:bg-secondary/80",
        destructive:
          "bg-transparent text-destructive",
        outline:
          "border-border text-foreground [a]:hover:bg-muted [a]:hover:text-muted-foreground",
        ghost:
          "hover:bg-muted hover:text-muted-foreground",
        link: "text-accent-foreground underline-offset-4 hover:underline",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "span"

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  )
}

export { Badge, badgeVariants }
