import { InventoryManagement } from './InventoryManagement';

/**
 * Unified Inventory & Procurement Dashboard.
 * Re-exports the full dynamic InventoryManagement module to eliminate duplicate maintenance
 * and prevent out-of-sync overwrites between procurement and stock features.
 */
export const InventoryProcurementDashboard = InventoryManagement;
