import type { Metadata } from 'next'
import './globals.css'
import Nav from '@/components/nav'
import CommandPalette from '@/components/command-palette'
import SWRegister from '@/components/sw-register'
import PageEnter from '@/components/page-enter'
import ExternalLinkInterceptor from '@/components/external-link-interceptor'
import { UpdateBanner } from '@/components/app-updater'
import OnboardingGate from '@/components/onboarding-gate'
import ContextualHelp from '@/components/contextual-help'

export const metadata: Metadata = {
  title: 'Midor Studio',
  description: 'Interfaz del Second Brain: búsqueda, aprendizaje y rutas sobre tu vault Obsidian.',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="es" suppressHydrationWarning>
      {/* Anti-flash: apply stored theme before React hydrates */}
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('theme');if(t==='light')document.documentElement.classList.add('light');}catch(e){}})()`,
          }}
        />
      </head>
      <body className="flex min-h-screen text-[var(--apple-label)] antialiased">
        <OnboardingGate>
          <SWRegister />
          <ExternalLinkInterceptor />
          <UpdateBanner />
          <Nav />
          <main className="midor-main flex-1 min-w-0 overflow-auto pt-12 md:pt-0">
            <PageEnter>{children}</PageEnter>
          </main>
          <CommandPalette />
          <ContextualHelp />
        </OnboardingGate>
      </body>
    </html>
  )
}
