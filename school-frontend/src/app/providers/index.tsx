import React from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from '../../lib/queryClient'
import { TenantProvider } from '../../lib/tenantContext'
import { AppToaster } from '../../lib/toast'

export const AppProviders: React.FC<React.PropsWithChildren> = ({ children }) => {
  return (
    <QueryClientProvider client={queryClient}>
      <TenantProvider>
        <AppToaster />
        {children}
      </TenantProvider>
    </QueryClientProvider>
  )
}
