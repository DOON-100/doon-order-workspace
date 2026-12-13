import type { ComponentProps, ElementType } from "react"
import { cn } from "@/lib/utils"

export function uiSlot<T extends ElementType>(tag: T, slot: string, classes?: string) {
  const Element: ElementType = tag
  function Slot(props: ComponentProps<T>) {
    if (classes === undefined) return <Element data-slot={slot} {...props} />
    const { className, ...rest } = props
    return <Element data-slot={slot} className={cn(classes, className)} {...rest} />
  }
  Slot.displayName = slot
  return Slot
}
