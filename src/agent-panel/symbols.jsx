/**
 * The panel's symbols, drawn in its own code so nothing is fetched for them. They are Lucide's
 * drawings, as `@uniweb/icons` holds them, under Lucide's license:
 *
 * ISC License
 *
 * Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT).
 * All other copyright (c) for Lucide are held by Lucide Contributors 2022.
 *
 * Permission to use, copy, modify, and/or distribute this software for any purpose with or without
 * fee is hereby granted, provided that the above copyright notice and this permission notice appear
 * in all copies.
 *
 * THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS
 * SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE
 * AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
 * WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT,
 * NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE
 * OF THIS SOFTWARE.
 */
import { cn } from '@uniweb/kit'

function Drawn({ className, children }) {
  return (
    <svg
      viewBox='0 0 24 24'
      fill='none'
      stroke='currentColor'
      strokeWidth='2'
      strokeLinecap='round'
      strokeLinejoin='round'
      aria-hidden='true'
      focusable='false'
      className={cn('size-4 shrink-0', className)}
    >
      {children}
    </svg>
  )
}

/**
 * The arc turns inside its box, never the box: a turning box's corners reach past its row, and a
 * list counts them in how far it scrolls, so a conversation at its end would move a pixel or two
 * with each turn. The arc stays inside the box at every angle.
 */
const TURNING = { transformBox: 'view-box', transformOrigin: '12px 12px' }

export const Spinner = ({ className }) => (
  <Drawn className={className}>
    <g className='animate-spin' style={TURNING}>
      <path d='M21 12a9 9 0 1 1-6.219-8.56' />
    </g>
  </Drawn>
)

export const Check = ({ className }) => (
  <Drawn className={className}>
    <path d='M20 6 9 17l-5-5' />
  </Drawn>
)

export const Cross = ({ className }) => (
  <Drawn className={className}>
    <path d='M18 6 6 18' />
    <path d='m6 6 12 12' />
  </Drawn>
)

export const Alert = ({ className }) => (
  <Drawn className={className}>
    <circle cx='12' cy='12' r='10' />
    <line x1='12' x2='12' y1='8' y2='12' />
    <line x1='12' x2='12.01' y1='16' y2='16' />
  </Drawn>
)

export const Square = ({ className }) => (
  <Drawn className={className}>
    <rect width='18' height='18' x='3' y='3' rx='2' />
  </Drawn>
)

export const Minus = ({ className }) => (
  <Drawn className={className}>
    <path d='M5 12h14' />
  </Drawn>
)

export const Send = ({ className }) => (
  <Drawn className={className}>
    <path d='M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z' />
    <path d='m21.854 2.147-10.94 10.939' />
  </Drawn>
)

export const Paperclip = ({ className }) => (
  <Drawn className={className}>
    <path d='m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48' />
  </Drawn>
)

export const Trash = ({ className }) => (
  <Drawn className={className}>
    <path d='M3 6h18' />
    <path d='M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6' />
    <path d='M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2' />
    <line x1='10' x2='10' y1='11' y2='17' />
    <line x1='14' x2='14' y1='11' y2='17' />
  </Drawn>
)

export const Pencil = ({ className }) => (
  <Drawn className={className}>
    <path d='M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z' />
    <path d='m15 5 4 4' />
  </Drawn>
)

export const Plus = ({ className }) => (
  <Drawn className={className}>
    <path d='M5 12h14' />
    <path d='M12 5v14' />
  </Drawn>
)

export const Again = ({ className }) => (
  <Drawn className={className}>
    <path d='M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8' />
    <path d='M3 3v5h5' />
  </Drawn>
)

export const Info = ({ className }) => (
  <Drawn className={className}>
    <circle cx='12' cy='12' r='10' />
    <path d='M12 16v-4' />
    <path d='M12 8h.01' />
  </Drawn>
)

export const ChevronDown = ({ className }) => (
  <Drawn className={className}>
    <path d='m6 9 6 6 6-6' />
  </Drawn>
)

export const Conversations = ({ className }) => (
  <Drawn className={className}>
    <path d='M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z' />
    <path d='M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1' />
  </Drawn>
)

export const Hand = ({ className }) => (
  <Drawn className={className}>
    <path d='M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2' />
    <path d='M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2' />
    <path d='M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8' />
    <path d='M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15' />
  </Drawn>
)

export const Thinking = ({ className }) => (
  <Drawn className={className}>
    <path d='M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z' />
    <path d='M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z' />
    <path d='M15 13a4.5 4.5 0 0 1-3-4 4.5 4.5 0 0 1-3 4' />
    <path d='M17.599 6.5a3 3 0 0 0 .399-1.375' />
    <path d='M6.003 5.125A3 3 0 0 0 6.401 6.5' />
    <path d='M3.477 10.896a4 4 0 0 1 .585-.396' />
    <path d='M19.938 10.5a4 4 0 0 1 .585.396' />
    <path d='M6 18a4 4 0 0 1-1.967-.516' />
    <path d='M19.967 17.484A4 4 0 0 1 18 18' />
  </Drawn>
)
