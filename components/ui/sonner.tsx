"use client"

import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { Toaster as Sonner, type ToasterProps } from "sonner"

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="light"
      position="top-center"
      visibleToasts={3}
      offset={16}
      className="toaster group doon-toaster"
      icons={{
        success: <CircleCheckIcon className="size-4 text-emerald-600" />,
        info: <InfoIcon className="size-4 text-[#0071e3]" />,
        warning: <TriangleAlertIcon className="size-4 text-amber-600" />,
        error: <OctagonXIcon className="size-4 text-red-600" />,
        loading: <Loader2Icon className="size-4 animate-spin text-zinc-700" />,
      }}
      toastOptions={{
        classNames: {
          toast: "doon-toast",
          title: "doon-toast-title",
          description: "doon-toast-desc",
          actionButton: "doon-toast-action",
          cancelButton: "doon-toast-cancel",
        },
      }}
      style={
        {
          "--normal-bg": "var(--surface)",
          "--normal-text": "var(--text)",
          "--normal-border": "var(--border)",
          "--border-radius": "999px",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
