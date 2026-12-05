import { LibraryManagement } from './LibraryManagement';

/**
 * Unified Library Management Dashboard.
 * Re-exports the full dynamic LibraryManagement module to eliminate duplicate maintenance
 * and prevent out-of-sync overwrites between circulation and catalog features.
 */
export const LibraryManagementDashboard = LibraryManagement;
