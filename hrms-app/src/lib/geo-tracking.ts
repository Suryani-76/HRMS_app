// ============================================================================
// Live GPS Location Tracking Engine for Employee Attendance
// - Uses real HTML5 High-Accuracy Device GPS / Wi-Fi Triangulation (navigator.geolocation)
// - Two-stage acquisition (High-Accuracy GNSS/Wi-Fi -> Standard Wi-Fi fallback)
// - Continuous live watchPosition refinement for real-time lat/lng updates
// - Never overwrites real coordinates with ISP gateway IP cities (e.g. Ghaziabad)
// ============================================================================

export interface GeoLocationData {
  latitude: number
  longitude: number
  accuracy: number // in meters
  altitude: number | null
  heading: number | null
  speed: number | null
  timestamp: string
  address?: string
  city?: string
  state?: string
  country?: string
  postalCode?: string
  isOfficeLocation: boolean
  distanceFromOfficeMeters?: number
  workMode: 'Office Premises' | 'WFH'
  mapUrl: string
  source: 'device-gps' | 'network-wifi' | 'ip-fallback' | 'cached'
}

export class GpsTrackingError extends Error {
  code: 'PERMISSION_DENIED' | 'POSITION_UNAVAILABLE' | 'TIMEOUT' | 'UNSUPPORTED'

  constructor(
    code: 'PERMISSION_DENIED' | 'POSITION_UNAVAILABLE' | 'TIMEOUT' | 'UNSUPPORTED',
    message: string
  ) {
    super(message)
    this.name = 'GpsTrackingError'
    this.code = code
  }
}

// Configurable Corporate Office Locations
// Office Coordinates: 17°27'00.6"N 78°23'13.2"E
// Latitude: 17 + 27/60 + 0.6/3600 = 17.450167
// Longitude: 78 + 23/60 + 13.2/3600 = 78.387000
export const OFFICE_LOCATIONS = [
  {
    name: 'Office Premises (Hyderabad HQ)',
    latitude: 17.450167,
    longitude: 78.387000,
    radiusMeters: 500, // 500 meters geofence radius around Office Premises
  },
]

export const OFFICE_COORDINATES = OFFICE_LOCATIONS[0]

export const SIMULATED_LOCATION_KEY = 'oklut_simulated_work_mode'

const STORAGE_LAST_LOCATION_KEY = 'oklut_last_gps_location'
const GEOCODE_CACHE_STORAGE_KEY = 'oklut_reverse_geocode_cache_v2'
const MAX_CACHED_GPS_AGE_MS = 10 * 60 * 1000 // 10 minutes

// In-memory reverse-geocode cache keyed by ~110m grid cell ("lat.toFixed(3),lng.toFixed(3)")
const memoryGeocodeCache = new Map<
  string,
  { address: string; city: string; state: string; country: string; postalCode?: string }
>()

// Shared in-flight promise to deduplicate simultaneous mount calls across Topbar & Dashboard
let inFlightLocationPromise: Promise<GeoLocationData> | null = null

// Shared singleton watchPosition state
let activeWatchId: number | null = null
let activeWatchSubscribers = 0
let latestWatchedLocation: GeoLocationData | null = null

/**
 * Gets currently active simulated location mode ('auto' | 'office' | 'wfh')
 */
export function getSimulatedLocationMode(): 'auto' | 'office' | 'wfh' {
  if (typeof window === 'undefined') return 'auto'
  try {
    const mode = localStorage.getItem(SIMULATED_LOCATION_KEY)
    if (mode === 'office' || mode === 'wfh') return mode
  } catch {}
  return 'auto'
}

/**
 * Sets simulated location mode for testing and dispatches update event
 */
export function setSimulatedLocationMode(mode: 'auto' | 'office' | 'wfh'): void {
  if (typeof window === 'undefined') return
  try {
    if (mode === 'auto') {
      localStorage.removeItem(SIMULATED_LOCATION_KEY)
    } else {
      localStorage.setItem(SIMULATED_LOCATION_KEY, mode)
    }
    window.dispatchEvent(new CustomEvent('oklut-location-mode-changed', { detail: { mode } }))
  } catch {}
}

/**
 * Calculates Great-Circle distance between two points in meters using Haversine formula
 */
export function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371e3 // Earth radius in meters
  const phi1 = (lat1 * Math.PI) / 180
  const phi2 = (lat2 * Math.PI) / 180
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))

  return Math.round(R * c)
}

/**
 * Determines closest office and geofence work mode:
 * - Inside 17°27'00.6"N 78°23'13.2"E geofence (radius 500m + indoor Wi-Fi accuracy margin) => 'Office Premises'
 * - Anywhere else => 'WFH'
 */
export function evaluateOfficeGeofence(
  lat: number,
  lng: number,
  accuracy?: number
): { isOffice: boolean; distanceMeters: number; closestOffice: string; workMode: 'Office Premises' | 'WFH' } {
  let minDistance = Infinity
  let matchedOffice = OFFICE_LOCATIONS[0]

  for (const office of OFFICE_LOCATIONS) {
    const dist = calculateDistanceMeters(lat, lng, office.latitude, office.longitude)
    if (dist < minDistance) {
      minDistance = dist
      matchedOffice = office
    }
  }

  // Account for indoor Wi-Fi / GPS accuracy margin (up to 350m when device reports coarse indoor radius)
  const margin = accuracy && accuracy <= 1200 ? Math.min(accuracy, 350) : 0
  const isOffice = minDistance <= matchedOffice.radiusMeters + margin
  const workMode: 'Office Premises' | 'WFH' = isOffice ? 'Office Premises' : 'WFH'

  return {
    isOffice,
    distanceMeters: minDistance,
    closestOffice: matchedOffice.name,
    workMode,
  }
}

/**
 * Generates an interactive Google Maps URL for coordinates
 */
export function formatGoogleMapsUrl(latitude: number, longitude: number): string {
  return `https://www.google.com/maps?q=${latitude},${longitude}`
}

function formatCoordString(latitude: number, longitude: number): string {
  const latStr = `${Math.abs(latitude).toFixed(4)}°${latitude >= 0 ? 'N' : 'S'}`
  const lngStr = `${Math.abs(longitude).toFixed(4)}°${longitude >= 0 ? 'E' : 'W'}`
  return `${latStr}, ${lngStr}`
}

function readCachedGeocode(key: string) {
  const mem = memoryGeocodeCache.get(key)
  if (mem) return mem
  if (typeof window === 'undefined') return null
  try {
    const raw = sessionStorage.getItem(GEOCODE_CACHE_STORAGE_KEY)
    if (raw) {
      const map = JSON.parse(raw) as Record<
        string,
        { address: string; city: string; state: string; country: string; postalCode?: string }
      >
      if (map[key]) {
        memoryGeocodeCache.set(key, map[key])
        return map[key]
      }
    }
  } catch {}
  return null
}

function writeCachedGeocode(
  key: string,
  val: { address: string; city: string; state: string; country: string; postalCode?: string }
) {
  memoryGeocodeCache.set(key, val)
  if (typeof window === 'undefined') return
  try {
    const raw = sessionStorage.getItem(GEOCODE_CACHE_STORAGE_KEY)
    const map = raw ? JSON.parse(raw) : {}
    map[key] = val
    sessionStorage.setItem(GEOCODE_CACHE_STORAGE_KEY, JSON.stringify(map))
  } catch {}
}

async function fetchJsonWithTimeout(url: string, timeoutMs: number): Promise<any | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Reverse geocodes coordinates to street, city, state, country with strict timeouts & caching.
 * Never blocks or fails GPS tracking if external geocoding APIs are slow or unreachable.
 */
export async function reverseGeocode(
  latitude: number,
  longitude: number
): Promise<{
  address: string
  city: string
  state: string
  country: string
  postalCode?: string
}> {
  const cacheKey = `${latitude.toFixed(3)},${longitude.toFixed(3)}`
  const cached = readCachedGeocode(cacheKey)
  if (cached) return cached

  // Method 1: OpenStreetMap Nominatim (with strict 2.2s timeout)
  const osmData = await fetchJsonWithTimeout(
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}&zoom=18&accept-language=en`,
    2200
  )
  if (osmData && osmData.address) {
    const addr = osmData.address
    const city =
      addr.city ||
      addr.town ||
      addr.municipality ||
      addr.city_district ||
      addr.suburb ||
      addr.village ||
      addr.county ||
      ''
    const state = addr.state || ''
    const country = addr.country || 'India'
    const postalCode = addr.postcode || ''
    const locality = addr.suburb || addr.neighbourhood || addr.road || ''
    const parts = Array.from(new Set([locality, city, state, country].filter(Boolean)))
    if (city || state) {
      const result = {
        address: parts.join(', '),
        city: city || state,
        state,
        country,
        postalCode,
      }
      writeCachedGeocode(cacheKey, result)
      return result
    }
  }

  // Method 2: BigDataCloud client reverse geocode WITH explicit lat/lng & strict 2.2s timeout
  const bdcData = await fetchJsonWithTimeout(
    `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latitude}&longitude=${longitude}&localityLanguage=en`,
    2200
  )
  if (bdcData && (bdcData.city || bdcData.locality || bdcData.principalSubdivision)) {
    const city = bdcData.city || bdcData.locality || bdcData.principalSubdivision || ''
    const state = bdcData.principalSubdivision || ''
    const country = bdcData.countryName || 'India'
    const postalCode = bdcData.postcode || ''
    const parts = Array.from(new Set([bdcData.locality, city, state, country].filter(Boolean)))
    const result = {
      address: parts.join(', '),
      city,
      state,
      country,
      postalCode,
    }
    writeCachedGeocode(cacheKey, result)
    return result
  }

  // Deterministic regional fallback if offline/rate-limited (Hyderabad metro bounding box check)
  const isHyderabadRegion =
    latitude >= 17.15 && latitude <= 17.65 && longitude >= 78.15 && longitude <= 78.75
  if (isHyderabadRegion) {
    return {
      address: `Hyderabad, Telangana (${formatCoordString(latitude, longitude)})`,
      city: 'Hyderabad',
      state: 'Telangana',
      country: 'India',
    }
  }

  return {
    address: formatCoordString(latitude, longitude),
    city: formatCoordString(latitude, longitude),
    state: '',
    country: '',
  }
}

/**
 * Gets verified cached GPS location from localStorage (purges any legacy ip-fallback entries)
 */
export function getLastCachedLocation(): GeoLocationData | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(STORAGE_LAST_LOCATION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as GeoLocationData
    // Purge legacy ISP IP fallback entries (e.g. Ghaziabad ±2000m) so they never pollute GPS state
    if (
      !parsed ||
      typeof parsed.latitude !== 'number' ||
      typeof parsed.longitude !== 'number' ||
      parsed.source === 'ip-fallback' ||
      parsed.accuracy >= 1500
    ) {
      localStorage.removeItem(STORAGE_LAST_LOCATION_KEY)
      return null
    }
    const ageMs = Date.now() - new Date(parsed.timestamp).getTime()
    if (Number.isFinite(ageMs) && ageMs > MAX_CACHED_GPS_AGE_MS) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

function saveVerifiedGpsCache(locData: GeoLocationData) {
  latestWatchedLocation = locData
  if (typeof window === 'undefined') return
  if (locData.source === 'ip-fallback') return
  try {
    localStorage.setItem(STORAGE_LAST_LOCATION_KEY, JSON.stringify(locData))
  } catch {}
}

function broadcastGpsUpdate(locData: GeoLocationData) {
  if (typeof window === 'undefined') return
  try {
    window.dispatchEvent(new CustomEvent('oklut-gps-refreshed', { detail: locData }))
  } catch {}
}

async function buildGeoLocationFromCoords(pos: GeolocationPosition): Promise<GeoLocationData> {
  const { latitude, longitude, accuracy, altitude, heading, speed } = pos.coords
  const timestamp = new Date(pos.timestamp || Date.now()).toISOString()
  const geofence = evaluateOfficeGeofence(latitude, longitude, accuracy)

  // Fast initial payload before/alongside reverse geocode
  const baseCity = geofence.isOffice ? 'Hyderabad' : undefined
  const baseAddress = geofence.isOffice
    ? `Office Premises (Hyderabad HQ · ${formatCoordString(latitude, longitude)})`
    : formatCoordString(latitude, longitude)

  const locData: GeoLocationData = {
    latitude: Number(latitude.toFixed(6)),
    longitude: Number(longitude.toFixed(6)),
    accuracy: Math.max(1, Math.round(accuracy || 20)),
    altitude: altitude !== null && altitude !== undefined ? Math.round(altitude) : null,
    heading: heading !== null && heading !== undefined ? Math.round(heading) : null,
    speed: speed !== null && speed !== undefined ? Math.round(speed) : null,
    timestamp,
    address: baseAddress,
    city: baseCity,
    state: geofence.isOffice ? 'Telangana' : undefined,
    country: geofence.isOffice ? 'India' : undefined,
    isOfficeLocation: geofence.isOffice,
    distanceFromOfficeMeters: geofence.distanceMeters,
    workMode: geofence.workMode,
    mapUrl: formatGoogleMapsUrl(latitude, longitude),
    source: accuracy <= 100 ? 'device-gps' : 'network-wifi',
  }

  // Enrich with reverse geocoding (bounded by strict 2.2s timeout inside reverseGeocode)
  try {
    const geocoded = await reverseGeocode(latitude, longitude)
    locData.city = geofence.isOffice ? geocoded.city || 'Hyderabad' : geocoded.city
    locData.state = geocoded.state || locData.state
    locData.country = geocoded.country || locData.country
    locData.postalCode = geocoded.postalCode
    locData.address = geofence.isOffice
      ? `Office Premises (${geocoded.address || 'Hyderabad HQ'})`
      : geocoded.address || baseAddress
  } catch {}

  saveVerifiedGpsCache(locData)
  return locData
}

function requestBrowserPosition(options: PositionOptions): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options)
  })
}

/**
 * Refines an initial coarse GPS fix by listening briefly (up to maxWaitMs) for a sharper hardware/Wi-Fi sample.
 */
function refinePositionSample(
  initialPos: GeolocationPosition,
  maxWaitMs = 2200
): Promise<GeolocationPosition> {
  if ((initialPos.coords.accuracy || 0) <= 100) {
    return Promise.resolve(initialPos)
  }

  return new Promise((resolve) => {
    let bestPos = initialPos
    let settled = false
    let watchId: number | null = null

    const finish = (pos: GeolocationPosition) => {
      if (settled) return
      settled = true
      if (watchId !== null) {
        try {
          navigator.geolocation.clearWatch(watchId)
        } catch {}
      }
      resolve(pos)
    }

    const timer = setTimeout(() => finish(bestPos), maxWaitMs)

    try {
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          if (pos.coords.accuracy < bestPos.coords.accuracy) {
            bestPos = pos
          }
          const geofence = evaluateOfficeGeofence(
            pos.coords.latitude,
            pos.coords.longitude,
            pos.coords.accuracy
          )
          if (pos.coords.accuracy <= 65 || geofence.isOffice) {
            clearTimeout(timer)
            finish(bestPos)
          }
        },
        () => {
          // keep bestPos so far
        },
        {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: maxWaitMs,
        }
      )
    } catch {
      clearTimeout(timer)
      finish(bestPos)
    }
  })
}

async function getBrowserPermissionState(): Promise<'granted' | 'denied' | 'prompt' | 'unknown'> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) return 'unknown'
  try {
    const status = await navigator.permissions.query({ name: 'geolocation' })
    return status.state as 'granted' | 'denied' | 'prompt'
  } catch {
    return 'unknown'
  }
}

async function acquireVerifiedDeviceGps(forceRefresh: boolean): Promise<GeoLocationData> {
  if (typeof window === 'undefined' || !navigator?.geolocation) {
    throw new GpsTrackingError(
      'UNSUPPORTED',
      'Browser geolocation is not supported in this environment.'
    )
  }

  const permState = await getBrowserPermissionState()
  if (permState === 'denied') {
    throw new GpsTrackingError(
      'PERMISSION_DENIED',
      'Browser location permission is blocked. Click the lock/tune icon in the address bar, set Location to Allow, and refresh.'
    )
  }

  // Give user ample time if browser permission popup is currently awaiting click
  const highAccTimeout = permState === 'prompt' ? 30000 : 12000

  let position: GeolocationPosition | null = null
  let lastError: GeolocationPositionError | null = null

  // Stage 1: Fresh High-accuracy GPS / Wi-Fi BSSID triangulation (maximumAge: 0 forces live reading)
  try {
    const rawPos = await requestBrowserPosition({
      enableHighAccuracy: true,
      timeout: highAccTimeout,
      maximumAge: 0,
    })
    position = await refinePositionSample(rawPos, 2500)
  } catch (err: any) {
    lastError = err as GeolocationPositionError
    // If user explicitly clicked Block/Deny, stop immediately instead of retrying
    if (lastError && lastError.code === 1) {
      throw new GpsTrackingError(
        'PERMISSION_DENIED',
        'Location access was denied. Please allow Location access for this site in your browser settings.'
      )
    }
  }

  // Stage 2: Standard Wi-Fi / OS network location fallback (for laptops/desktops without GNSS satellite chip)
  if (!position) {
    try {
      position = await requestBrowserPosition({
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: forceRefresh ? 0 : 20000,
      })
    } catch (err: any) {
      lastError = err as GeolocationPositionError
    }
  }

  if (position) {
    const locData = await buildGeoLocationFromCoords(position)
    broadcastGpsUpdate(locData)
    return locData
  }

  // Use recent verified GPS cache (never ISP IP fallback) if hardware temporarily timed out
  if (!forceRefresh) {
    const cached = getLastCachedLocation()
    if (cached) return cached
  }

  if (lastError?.code === 1) {
    throw new GpsTrackingError(
      'PERMISSION_DENIED',
      'Location permission blocked. Allow Location in browser site settings and Windows Location Services.'
    )
  }

  if (lastError?.code === 2) {
    throw new GpsTrackingError(
      'POSITION_UNAVAILABLE',
      'Unable to detect device GPS signal. Ensure Wi-Fi and Windows Location Services are turned ON.'
    )
  }

  throw new GpsTrackingError(
    'TIMEOUT',
    'GPS signal timed out. Ensure Wi-Fi / Location Services are enabled and click Refresh.'
  )
}

/**
 * Primary Geolocation Function:
 * 1. Purges any legacy ISP IP-fallback cache so wrong cities (like Ghaziabad) never appear.
 * 2. Respects explicit simulated mode ONLY if manually selected by user.
 * 3. Acquires verified high-accuracy device/Wi-Fi GPS coordinates with deduplication.
 */
export async function getCurrentGeoLocation(options?: { forceRefresh?: boolean }): Promise<GeoLocationData> {
  const forceRefresh = Boolean(options?.forceRefresh)

  // Always purge any legacy ip-fallback cache on read
  getLastCachedLocation()

  if (forceRefresh && typeof window !== 'undefined') {
    try {
      localStorage.removeItem(STORAGE_LAST_LOCATION_KEY)
    } catch {}
  }

  // Check explicit test simulation mode (only if user manually selected Office/WFH in Location dialog)
  const simMode = getSimulatedLocationMode()
  if (!forceRefresh && simMode === 'office') {
    const lat = OFFICE_COORDINATES.latitude
    const lng = OFFICE_COORDINATES.longitude
    return {
      latitude: lat,
      longitude: lng,
      accuracy: 10,
      altitude: null,
      heading: null,
      speed: null,
      timestamp: new Date().toISOString(),
      address: 'Office Premises (Hyderabad HQ · 17°27\'00.6"N 78°23\'13.2"E)',
      city: 'Hyderabad',
      state: 'Telangana',
      country: 'India',
      postalCode: '500081',
      isOfficeLocation: true,
      distanceFromOfficeMeters: 0,
      workMode: 'Office Premises',
      mapUrl: formatGoogleMapsUrl(lat, lng),
      source: 'device-gps',
    }
  }

  if (!forceRefresh && simMode === 'wfh') {
    const lat = 17.385044
    const lng = 78.486671
    const geofence = evaluateOfficeGeofence(lat, lng)
    return {
      latitude: lat,
      longitude: lng,
      accuracy: 25,
      altitude: null,
      heading: null,
      speed: null,
      timestamp: new Date().toISOString(),
      address: 'Home Residence / Remote Location (Hyderabad)',
      city: 'Hyderabad',
      state: 'Telangana',
      country: 'India',
      postalCode: '500001',
      isOfficeLocation: false,
      distanceFromOfficeMeters: geofence.distanceMeters,
      workMode: 'WFH',
      mapUrl: formatGoogleMapsUrl(lat, lng),
      source: 'device-gps',
    }
  }

  if (forceRefresh && simMode !== 'auto') {
    // Switching back to live GPS when user explicitly clicks Refresh GPS
    setSimulatedLocationMode('auto')
  }

  if (!forceRefresh && inFlightLocationPromise) {
    return inFlightLocationPromise
  }

  const promise = acquireVerifiedDeviceGps(forceRefresh).finally(() => {
    if (inFlightLocationPromise === promise) {
      inFlightLocationPromise = null
    }
  })

  if (!forceRefresh) {
    inFlightLocationPromise = promise
  }

  return promise
}

/**
 * Starts continuous live hardware/Wi-Fi GPS tracking via navigator.geolocation.watchPosition.
 * Automatically broadcasts 'oklut-gps-refreshed' whenever coordinates sharpen or move >= 15m.
 */
export function startLiveGpsWatch(): () => void {
  if (typeof window === 'undefined' || !navigator?.geolocation) {
    return () => {}
  }

  activeWatchSubscribers += 1

  if (activeWatchId === null) {
    try {
      activeWatchId = navigator.geolocation.watchPosition(
        async (pos) => {
          if (getSimulatedLocationMode() !== 'auto') return

          const newAcc = Math.round(pos.coords.accuracy || 9999)
          const prev = latestWatchedLocation

          if (prev) {
            const movedMeters = calculateDistanceMeters(
              prev.latitude,
              prev.longitude,
              pos.coords.latitude,
              pos.coords.longitude
            )
            const accuracyImproved = newAcc + 10 < prev.accuracy
            // Ignore redundant jitter if accuracy didn't improve and user moved < 15m
            if (!accuracyImproved && movedMeters < 15) {
              return
            }
            // Do not overwrite a sharp fix (±40m) with a sudden coarse cell jump (±900m)
            if (prev.accuracy <= 80 && newAcc > prev.accuracy * 3 && movedMeters < newAcc) {
              return
            }
          }

          const updated = await buildGeoLocationFromCoords(pos)
          broadcastGpsUpdate(updated)
        },
        () => {
          // Handled cleanly by getCurrentGeoLocation error reporting
        },
        {
          enableHighAccuracy: true,
          maximumAge: 5000,
          timeout: 20000,
        }
      )
    } catch {
      activeWatchId = null
    }
  }

  return () => {
    activeWatchSubscribers = Math.max(0, activeWatchSubscribers - 1)
    if (activeWatchSubscribers === 0 && activeWatchId !== null) {
      try {
        navigator.geolocation.clearWatch(activeWatchId)
      } catch {}
      activeWatchId = null
    }
  }
}

/**
 * Watches browser geolocation permission status ('granted' | 'denied' | 'prompt')
 */
export function watchLocationPermission(
  onChange: (status: 'granted' | 'denied' | 'prompt') => void
): () => void {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return () => {}
  }

  let isMounted = true
  navigator.permissions
    .query({ name: 'geolocation' })
    .then((permissionStatus) => {
      if (!isMounted) return
      onChange(permissionStatus.state as any)

      permissionStatus.onchange = () => {
        if (!isMounted) return
        onChange(permissionStatus.state as any)
      }
    })
    .catch(() => {})

  return () => {
    isMounted = false
  }
}

/**
 * Formats structured GPS metadata tag for attendance.notes
 */
export function formatGpsNotesTag(loc: GeoLocationData): string {
  const cityPart = loc.city
    ? loc.state
      ? `${loc.city}, ${loc.state}`
      : loc.city
    : formatCoordString(loc.latitude, loc.longitude)
  const modeShort = loc.isOfficeLocation ? 'Office Premises' : 'WFH'
  return `[GPS: ${loc.latitude.toFixed(6)}, ${loc.longitude.toFixed(6)} | Loc: ${cityPart} | Acc: ±${loc.accuracy}m | Mode: ${modeShort}]`
}

/**
 * Parses GPS tracking data from an attendance record notes string
 */
export function parseGpsFromNotes(notes?: string | null): {
  latitude: number
  longitude: number
  locationName: string
  accuracy?: number
  mode?: string
  mapUrl: string
} | null {
  if (!notes) return null

  const gpsMatch = notes.match(
    /\[GPS:\s*([-\d.]+),\s*([-\d.]+)(?:\s*\|\s*Loc:\s*([^|\]]+))?(?:\s*\|\s*Acc:\s*±?(\d+)m)?(?:\s*\|\s*Mode:\s*([^|\]]+))?\]/i
  )
  if (gpsMatch) {
    const lat = parseFloat(gpsMatch[1])
    const lng = parseFloat(gpsMatch[2])
    const locationName = (gpsMatch[3] || '').trim() || `${lat.toFixed(4)}, ${lng.toFixed(4)}`
    const accuracy = gpsMatch[4] ? parseInt(gpsMatch[4], 10) : undefined
    const mode = (gpsMatch[5] || '').trim() || undefined

    return {
      latitude: lat,
      longitude: lng,
      locationName,
      accuracy,
      mode,
      mapUrl: formatGoogleMapsUrl(lat, lng),
    }
  }

  const simpleMatch = notes.match(/([-\d]{1,3}\.\d{4,}),\s*([-\d]{1,3}\.\d{4,})/)
  if (simpleMatch) {
    const lat = parseFloat(simpleMatch[1])
    const lng = parseFloat(simpleMatch[2])
    return {
      latitude: lat,
      longitude: lng,
      locationName: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
      mapUrl: formatGoogleMapsUrl(lat, lng),
    }
  }

  return null
}
