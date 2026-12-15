import { Menu, LogOut, User, Settings, Building2, Laptop } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { useState, useEffect, useCallback, useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { useAuth } from '@/features/auth/auth-context'
import { initials } from '@/lib/utils'
import { NotificationCenter } from './notification-center'
import {
  getCurrentGeoLocation,
  getSimulatedLocationMode,
  type GeoLocationData
} from '@/lib/geo-tracking'
import { useTodayAttendance } from '@/hooks/use-queries'

interface TopbarProps {
  onMenuClick: () => void
}

export function Topbar({ onMenuClick }: TopbarProps) {
  const { user, employee, logout } = useAuth()
  const { pathname } = useLocation()
  const isDashboard = pathname === '/' || pathname === ''

  const [currentLoc, setCurrentLoc] = useState<GeoLocationData | null>(null)
  const [activeSimMode, setActiveSimMode] = useState<'auto' | 'office' | 'wfh'>(() => getSimulatedLocationMode())

  const { data: todayAttendance } = useTodayAttendance(employee?.id)
  const todayRecord = Array.isArray(todayAttendance) && employee?.id ? todayAttendance[0] : null
  const todayNotes = todayRecord?.notes || ''

  const loadLoc = useCallback(async () => {
    try {
      const loc = await getCurrentGeoLocation()
      setCurrentLoc(loc)
      setActiveSimMode(getSimulatedLocationMode())
    } catch {
      setCurrentLoc(null)
      setActiveSimMode(getSimulatedLocationMode())
    }
  }, [])

  useEffect(() => {
    loadLoc()
    const handleLocChange = () => {
      loadLoc()
      setActiveSimMode(getSimulatedLocationMode())
    }
    const handleGpsRefreshed = (e: Event) => {
      const detail = (e as CustomEvent<GeoLocationData>).detail
      if (detail) {
        setCurrentLoc(detail)
        setActiveSimMode(getSimulatedLocationMode())
      } else {
        loadLoc()
      }
    }
    window.addEventListener('oklut-location-mode-changed', handleLocChange)
    window.addEventListener('oklut-gps-refreshed', handleGpsRefreshed)
    return () => {
      window.removeEventListener('oklut-location-mode-changed', handleLocChange)
      window.removeEventListener('oklut-gps-refreshed', handleGpsRefreshed)
    }
  }, [loadLoc])

  const isOffice = useMemo(() => {
    // 1. Explicit user selection / simulation mode
    if (activeSimMode === 'office') return true
    if (activeSimMode === 'wfh') return false

    // 2. Live geolocation detection takes precedence when available
    if (currentLoc) {
      return currentLoc.isOfficeLocation
    }

    // 3. Today's attendance punch status fallback
    if (todayNotes.includes('Mode: Office Premises') || todayNotes.includes('is_office: true')) {
      return true
    }
    if (todayNotes.includes('Mode: WFH')) {
      return false
    }

    return false
  }, [activeSimMode, todayNotes, currentLoc])

  return (
    <>
      <header className="sticky top-0 z-40 flex h-16 items-center gap-3 border-b bg-background/95 px-4 backdrop-blur sm:px-6">
        <Button variant="ghost" size="icon" className="lg:hidden" onClick={onMenuClick}>
          <Menu className="h-5 w-5" />
        </Button>

        <div className="flex-1 flex items-center">
          {/* Read-only Login Location Badge (Dashboard only) */}
          {isDashboard && currentLoc && (
            <Badge
              variant="outline"
              className={`text-xs font-semibold px-2.5 py-1 gap-1.5 shadow-xs select-none ${
                isOffice
                  ? 'border-emerald-500/40 text-emerald-700 dark:text-emerald-300 bg-emerald-50/80 dark:bg-emerald-950/40'
                  : 'border-amber-500/40 text-amber-700 dark:text-amber-300 bg-amber-50/80 dark:bg-amber-950/40'
              }`}
            >
              {isOffice ? (
                <>
                  <Building2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Work From Office</span>
                  <span className="hidden sm:inline font-normal text-[11px] text-emerald-600/80 dark:text-emerald-400/80">
                    · Office Premises
                  </span>
                </>
              ) : (
                <>
                  <Laptop className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>WFH</span>
                  <span className="hidden sm:inline font-normal text-[11px] text-amber-600/80 dark:text-amber-400/80">
                    · Work From Home
                  </span>
                </>
              )}
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <NotificationCenter />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="ml-1 flex items-center gap-2 rounded-full p-1 hover:bg-accent">
                <Avatar className="h-8 w-8">
                  <AvatarFallback className="bg-primary text-xs text-primary-foreground">
                    {initials(employee?.first_name ?? user?.email?.[0], employee?.last_name ?? '')}
                  </AvatarFallback>
                </Avatar>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>
                <p className="truncate text-sm font-medium">
                  {employee ? `${employee.first_name} ${employee.last_name}` : user?.email}
                </p>
                <p className="text-xs font-normal text-muted-foreground capitalize">{user?.role?.name ?? 'Employee'}</p>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link to="/profile">
                  <User className="mr-2 h-4 w-4" /> My Profile
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/settings">
                  <Settings className="mr-2 h-4 w-4" /> Settings
                </Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => logout()}>
                <LogOut className="mr-2 h-4 w-4" /> Log out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
    </>
  )
}
