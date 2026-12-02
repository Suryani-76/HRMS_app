import { cn } from '@/lib/utils'
import logoUrl from '/oklut-logo.png'

interface LogoProps extends React.HTMLAttributes<HTMLDivElement> {
  size?: 'sm' | 'md' | 'lg' | 'xl'
  showText?: boolean
  trimmed?: boolean
}

export function Logo({ className, size = 'md', showText = true, trimmed = false, ...props }: LogoProps) {
  const sizeClasses = {
    sm: 'h-10',
    md: 'h-16',
    lg: 'h-24',
    xl: 'h-32',
  }

  if (trimmed) {
    const trimmedContainers = {
      sm: 'h-8 w-28',
      md: 'h-11 w-36',
      lg: 'h-14 w-44',
      xl: 'h-16 w-56',
    }
    const trimmedImages = {
      sm: 'h-28 w-28',
      md: 'h-36 w-36',
      lg: 'h-44 w-44',
      xl: 'h-56 w-56',
    }
    return (
      <div
        className={cn('inline-flex items-center justify-center overflow-hidden', trimmedContainers[size], className)}
        {...props}
      >
        <img
          src={logoUrl}
          alt="OKLUT Logo"
          className={cn('max-w-none shrink-0 object-contain', trimmedImages[size])}
        />
      </div>
    )
  }

  return (
    <div className={cn('flex items-center gap-2', className)} {...props}>
      <img
        src={logoUrl}
        alt="OKLUT Logo"
        className={cn('object-contain', sizeClasses[size])}
      />
    </div>
  )
}
