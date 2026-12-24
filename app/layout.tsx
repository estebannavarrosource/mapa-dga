import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import { Roboto } from 'next/font/google'
import './globals.css'

const roboto = Roboto({
  subsets: ['latin'],
  weight: ['400', '500', '700'],
  variable: '--font-roboto',
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'Visor ciudadano de calidad de aguas',
  description:
    'Explora en un mapa las estaciones de monitoreo de calidad de agua (ríos, quebradas, acuíferos y lagunas) y revisa su historial de mediciones en lenguaje simple.',
}

export const viewport: Viewport = {
  colorScheme: 'light',
  themeColor: '#003b8d',
  width: 'device-width',
  initialScale: 1,
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="es" className={`${roboto.variable} bg-background`}>
      <body className="antialiased">
        {children}
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
