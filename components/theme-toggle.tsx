'use client'

import { useState } from 'react'
import { Sun, Moon } from 'lucide-react'

export default function ThemeToggle() {
  const [light, setLight] = useState(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('light'),
  )

  function toggle() {
    const next = !light
    setLight(next)
    if (next) {
      document.documentElement.classList.add('light')
      localStorage.setItem('theme', 'light')
    } else {
      document.documentElement.classList.remove('light')
      localStorage.setItem('theme', 'dark')
    }
  }

  return (
    <button
      onClick={toggle}
      title={light ? 'Modo oscuro' : 'Modo claro'}
      className="flex items-center justify-center w-8 h-8 rounded-full text-[var(--apple-label-secondary)] hover:text-[var(--apple-label)] hover:bg-[var(--apple-fill)] transition-all"
      suppressHydrationWarning
    >
      <span suppressHydrationWarning>
        {light ? <Sun size={15} strokeWidth={1.75} /> : <Moon size={15} strokeWidth={1.75} />}
      </span>
    </button>
  )
}
