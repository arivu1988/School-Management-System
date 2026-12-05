import { HostelManagement } from './HostelManagement';

/**
 * Unified Hostel Management Dashboard.
 * Re-exports the full dynamic HostelManagement module to eliminate duplicate maintenance
 * and prevent out-of-sync overwrites between resident allocation and room features.
 */
export const HostelManagementDashboard = HostelManagement;
