import { useEffect } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from 'react-router-dom'
import { Toaster } from '@/components/ui/sonner'
import { ThemeProvider } from '@/components/providers/theme-provider'
import { AuthProvider } from '@/features/auth/auth-context'
import { router } from '@/router'
import { isSupabaseConfigured } from '@/lib/supabase'
import { SetupScreen } from '@/components/setup-screen'
import { ErrorBoundary } from '@/components/shared/error-boundary'
import { triggerAdminSync } from '@/lib/api/admin-db-sync'
import { drainPendingEmails } from '@/lib/api/email'

import { LaptopAutoCheckoutMonitor } from '@/components/shared/laptop-auto-checkout-monitor'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
  },
})

export default function App() {
  useEffect(() => {
    triggerAdminSync()

    // Flush any queued EMAIL_PENDING rows that could not be sent immediately.
    // Static hosting (GitHub Pages) has no backend, so the browser triggers the
    // server-side drain worker instead.
    const initialDrain = setTimeout(() => {
      if (isSupabaseConfigured) void drainPendingEmails()
    }, 5_000)
    const drainInterval = setInterval(() => {
      if (isSupabaseConfigured) void drainPendingEmails()
    }, 180_000)

    return () => {
      clearTimeout(initialDrain)
      clearInterval(drainInterval)
    }
  }, [])
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <AuthProvider>
            <LaptopAutoCheckoutMonitor />
            {isSupabaseConfigured ? (
              <RouterProvider router={router} />
            ) : (
              <SetupScreen />
            )}
            <Toaster position="top-right" richColors />
          </AuthProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  )
}
