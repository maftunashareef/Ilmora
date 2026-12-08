'use client'
import { RequireRole } from '@/components/RequireRole'
import { CenterScreen } from '@/views/center/CenterScreen'

/** The center's entrance screen with the live QR code: full window, no workspace menu. */
export default function Page() {
  return (
    <RequireRole role={['center']}>
      <CenterScreen />
    </RequireRole>
  )
}
