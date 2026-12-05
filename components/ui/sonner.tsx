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
      closeButton
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4 text-emerald-600" />,
        info: <InfoIcon className="size-4 text-blue-600" />,
        warning: <TriangleAlertIcon className="size-4 text-amber-600" />,
        error: <OctagonXIcon className="size-4 text-red-600" />,
        loading: <Loader2Icon className="size-4 animate-spin text-zinc-700" />,
      }}
      toastOptions={{
        classNames: {
          toast:
            "bg-[var(--surface)] text-[var(--text)] border border-[var(--border)] shadow-[var(--sh-lg)] rounded-[var(--r-lg)] text-[13px]",
          title: "font-semibold text-[var(--text)]",
          description: "text-[var(--text-2)] text-[12px]",
          actionButton:
            "bg-[var(--brand)] text-[var(--on-brand)] rounded-[var(--r-md)] text-[12px] font-medium",
          cancelButton:
            "bg-[var(--brand-50)] text-[var(--text)] rounded-[var(--r-md)] text-[12px]",
          closeButton:
            "bg-[var(--surface)] border border-[var(--border)] text-[var(--text-2)] hover:text-[var(--text)]",
        },
      }}
      style={
        {
          "--normal-bg": "var(--surface)",
          "--normal-text": "var(--text)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--r-lg)",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
