import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

interface BoardLinkProps {
  to: string
  children: ReactNode
  live?: boolean
}

export function BoardLink({ to, children, live = false }: BoardLinkProps) {
  return (
    <Link
      to={to}
      className="inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-tag border border-line bg-paper px-3 py-2 text-[15px] font-medium hover:border-select"
    >
      {live ? <span className="size-2 rounded-full bg-select animate-live" aria-hidden="true" /> : null}
      {children}
    </Link>
  )
}
