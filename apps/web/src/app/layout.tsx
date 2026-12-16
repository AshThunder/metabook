import type { Metadata, Viewport } from 'next'
import { Fredoka, JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google'
import './globals.css'

const fredoka = Fredoka({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-fredoka',
  display: 'swap',
})

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-jakarta',
  display: 'swap',
})

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
})

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL ||
      (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'http://localhost:3000'),
  ),
  title: 'Metabook — Smart Trader Dream Teams & Playbook | Powered by Centaur',
  description:
    'Turn noisy social trading calls into a balanced Dream Team portfolio with interactive 3D visuals, Loudest vs. Smartest debate reality checks, and real-world copy tests. Powered by Centaur.',
  openGraph: {
    title: 'Metabook — Smart Trader Dream Teams & Playbook',
    description:
      '5 independent winning traders beat the Top-5 leaderboard. Real-time 3D cartoon trading desk powered by Centaur.',
    images: [{ url: '/api/og/receipt?type=superteam', width: 1200, height: 630 }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Metabook — Powered by Centaur',
    description:
      'Dream Teams, Loudest vs. Smartest Debates & Factor-Hedged Portfolios powered by Centaur.',
    images: ['/api/og/receipt?type=superteam'],
  },
}

export const viewport: Viewport = {
  themeColor: '#FFF9F0',
  width: 'device-width',
  initialScale: 1,
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="en"
      className={`${fredoka.variable} ${plusJakartaSans.variable} ${jetbrainsMono.variable}`}
    >
      <body className="min-h-[100dvh] bg-[#FFF9F0] text-[#182230] font-sans selection:bg-[#FEF3C7] selection:text-[#182230]">
        {children}
      </body>
    </html>
  )
}
