import { useEffect } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from 'react-router-dom'
import { Toaster } from '@/components/ui/sonner'
import { ThemeProvider } from '@/components/providers/theme-provider'
import { AuthProvider, useAuth } from '@/features/auth/auth-context'
import { router } from '@/router'
import { isSupabaseConfigured } from '@/lib/supabase'
import { SetupScreen } from '@/components/setup-screen'
import { ErrorBoundary } from '@/components/shared/error-boundary'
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

function EmailDrainMonitor() {
  const { user, loading, isAdmin, isHR } = useAuth()

  useEffect(() => {
    if (!isSupabaseConfigured || loading || !user || (!isAdmin && !isHR)) {
      return
    }

    // Flush queued EMAIL_PENDING rows only when an authenticated HR/Admin user is signed in.
    const initialDrain = setTimeout(() => {
      void drainPendingEmails()
    }, 10_000)
    const drainInterval = setInterval(() => {
      void drainPendingEmails()
    }, 180_000)

    return () => {
      clearTimeout(initialDrain)
      clearInterval(drainInterval)
    }
  }, [user, loading, isAdmin, isHR])

  return null
}

export default function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <AuthProvider>
            <LaptopAutoCheckoutMonitor />
            <EmailDrainMonitor />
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
