/**
 * The frame of a figure on the About page: its title, the drawing, and a note
 * that says where its numbers come from or that they are invented.
 */
import type { ReactNode } from 'react'

export function AboutFigure({
  title,
  note,
  children,
}: {
  title: string
  note: ReactNode
  children: ReactNode
}) {
  return (
    <figure className="about-figure card">
      <figcaption className="about-figure__title">{title}</figcaption>
      {children}
      <p className="about-figure__note">{note}</p>
    </figure>
  )
}
