
import { uiSlot } from "./ui-slot"

const Card = uiSlot("div", "card", "flex flex-col gap-6 rounded-xl border bg-card py-6 text-card-foreground shadow-sm")
const CardHeader = uiSlot("div", "card-header", "@container/card-header grid auto-rows-min grid-rows-[auto_auto] items-start gap-2 px-6 has-data-[slot=card-action]:grid-cols-[1fr_auto] [.border-b]:pb-6")
const CardDescription = uiSlot("div", "card-description", "text-sm text-muted-foreground")
const CardContent = uiSlot("div", "card-content", "px-6")

export {
  Card,
  CardHeader,
  CardDescription,
  CardContent,
}
