// Mock data for the Smart Farm platform.
// One pilot farm, 6 plots, one Raspberry Pi 4 + ADS1115 controller.
// Shaped so it can later be swapped for real API calls with the same fields.

export const PERMISSIONS = {
  viewReports: 'View dashboard & reports',
  controlIrrigation: 'Control irrigation',
  editPlots: 'Edit plot settings',
  viewDevices: 'View device status',
}

export const users = [
  {
    id: 'u-admin',
    name: 'Admin',
    email: 'admin@smartfarm.app',
    password: 'admin123',
    role: 'admin',
    active: true,
    avatarInitials: 'AD',
  },
  {
    id: 'u-client',
    name: 'Client',
    email: 'client@smartfarm.app',
    password: 'client123',
    role: 'client',
    active: true,
    avatarInitials: 'CL',
    farmId: 'farm-1',
  },
  {
    id: 'u-member-1',
    name: 'Member',
    email: 'member@smartfarm.app',
    password: 'member123',
    role: 'member',
    active: true,
    farmId: 'farm-1',
    invitedBy: 'u-client',
    // viewDevices is the only farm-wide permission left — viewReports,
    // controlIrrigation and editPlots are now granted per plot (below), so
    // one member can have different abilities on different plots.
    permissions: {
      viewDevices: true,
    },
    // Each plot this member can see has its own permission set: full control
    // on Plot 1 & 2, view-only (no irrigation control) on Plot 3 — and no
    // entry at all for Plots 4-6, so they never see those.
    plotAccess: {
      'plot-1': { viewReports: true, controlIrrigation: true, editPlots: false },
      'plot-2': { viewReports: true, controlIrrigation: true, editPlots: false },
      'plot-3': { viewReports: true, controlIrrigation: false, editPlots: false },
    },
  },
]

export const farms = [
  {
    id: 'farm-1',
    name: 'Greenhouse Farm — Ismailia',
    clientId: 'u-client',
    location: 'Ismailia, Egypt',
    status: 'online',
    active: true,
    plotCount: 6,
    waterTankLevel: 64, // percent
    flowRateLpm: 3.2,
    totalWaterUsedLiters: 1840,
    createdAt: '2026-09-02',
  },
]

// irrigationMode: 'manual' | 'automatic' | 'timed' — manual is started/stopped
// by hand, automatic opens the valve on its own once moisture drops below
// moistureThreshold (and closes it once moisture recovers), and timed runs
// for durationMinutes then closes itself. All three still expose a manual
// Stop button whenever the valve is open.
export const plots = [
  { id: 'plot-1', farmId: 'farm-1', name: 'Plot 1', crop: 'Tomatoes', icon: 'tomato', moisture: 52, moistureThreshold: 35, status: 'ok', sensorConnected: true, valveOpen: true, lastWatered: '2026-11-19 09:10', irrigationMode: 'manual', durationMinutes: 15 },
  { id: 'plot-2', farmId: 'farm-1', name: 'Plot 2', crop: 'Peppers', icon: 'pepper', moisture: 45, moistureThreshold: 35, status: 'ok', sensorConnected: true, valveOpen: false, lastWatered: '2026-11-19 07:40', irrigationMode: 'manual', durationMinutes: 15 },
  { id: 'plot-3', farmId: 'farm-1', name: 'Plot 3', crop: 'Cucumbers', icon: 'cucumber', moisture: 18, moistureThreshold: 35, status: 'low', sensorConnected: true, valveOpen: true, lastWatered: '2026-11-18 18:05', irrigationMode: 'automatic', durationMinutes: 15 },
  { id: 'plot-4', farmId: 'farm-1', name: 'Plot 4', crop: 'Lettuce', icon: 'lettuce', moisture: 48, moistureThreshold: 30, status: 'ok', sensorConnected: true, valveOpen: false, lastWatered: '2026-11-19 06:50', irrigationMode: 'manual', durationMinutes: 15 },
  { id: 'plot-5', farmId: 'farm-1', name: 'Plot 5', crop: 'Strawberries', icon: 'strawberry', moisture: 39, moistureThreshold: 35, status: 'ok', sensorConnected: true, valveOpen: true, lastWatered: '2026-11-19 09:10', irrigationMode: 'timed', durationMinutes: 20 },
  { id: 'plot-6', farmId: 'farm-1', name: 'Plot 6', crop: 'Herbs', icon: 'sprout', moisture: 0, moistureThreshold: 30, status: 'offline', sensorConnected: false, valveOpen: false, lastWatered: '2026-11-17 12:00', irrigationMode: 'manual', durationMinutes: 15 },
]

export const moistureHistory = {
  'plot-1': [48, 46, 50, 44, 41, 55, 52],
  'plot-2': [40, 42, 39, 44, 47, 43, 45],
  'plot-3': [38, 33, 29, 25, 22, 20, 18],
  'plot-4': [50, 49, 47, 46, 48, 49, 48],
  'plot-5': [36, 38, 37, 35, 33, 41, 39],
  'plot-6': [41, 39, 36, 0, 0, 0, 0],
}

export const waterUsageHistory = [
  { day: 'Sat', liters: 210 },
  { day: 'Sun', liters: 280 },
  { day: 'Mon', liters: 170 },
  { day: 'Tue', liters: 350 },
  { day: 'Wed', liters: 245 },
  { day: 'Thu', liters: 305 },
  { day: 'Fri', liters: 195 },
]

export const devices = [
  { id: 'dev-controller', farmId: 'farm-1', name: 'Raspberry Pi 4 Controller', type: 'controller', status: 'online', lastSeen: '2026-11-19 10:02' },
  { id: 'dev-adc', farmId: 'farm-1', name: 'ADS1115 ADC Module', type: 'adc', status: 'online', lastSeen: '2026-11-19 10:02' },
  { id: 'dev-moist-1', farmId: 'farm-1', name: 'Soil Moisture — Plot 1', type: 'sensor', status: 'online', lastSeen: '2026-11-19 10:02' },
  { id: 'dev-moist-2', farmId: 'farm-1', name: 'Soil Moisture — Plot 2', type: 'sensor', status: 'online', lastSeen: '2026-11-19 10:02' },
  { id: 'dev-moist-3', farmId: 'farm-1', name: 'Soil Moisture — Plot 3', type: 'sensor', status: 'online', lastSeen: '2026-11-19 10:01' },
  { id: 'dev-moist-4', farmId: 'farm-1', name: 'Soil Moisture — Plot 4', type: 'sensor', status: 'online', lastSeen: '2026-11-19 10:02' },
  { id: 'dev-moist-5', farmId: 'farm-1', name: 'Soil Moisture — Plot 5', type: 'sensor', status: 'online', lastSeen: '2026-11-19 10:02' },
  { id: 'dev-moist-6', farmId: 'farm-1', name: 'Soil Moisture — Plot 6', type: 'sensor', status: 'offline', lastSeen: '2026-11-17 12:00' },
  { id: 'dev-flow', farmId: 'farm-1', name: 'Water Flow Sensor (farm-level)', type: 'sensor', status: 'online', lastSeen: '2026-11-19 10:02' },
  { id: 'dev-level', farmId: 'farm-1', name: 'Water Tank Level Sensor', type: 'sensor', status: 'online', lastSeen: '2026-11-19 10:02' },
  { id: 'dev-pump', farmId: 'farm-1', name: 'Main Water Pump', type: 'actuator', status: 'online', lastSeen: '2026-11-19 10:02' },
  { id: 'dev-valve-3', farmId: 'farm-1', name: 'Valve — Plot 3', type: 'actuator', status: 'malfunction', lastSeen: '2026-11-19 08:30' },
]

export const alerts = [
  { id: 'al-1', farmId: 'farm-1', plotId: 'plot-3', severity: 'critical', message: 'Plot 3 soil moisture low (18%)', time: '2026-11-19 09:55' },
  { id: 'al-2', farmId: 'farm-1', severity: 'warning', message: 'Water tank level below 65%', time: '2026-11-19 08:20' },
  { id: 'al-3', farmId: 'farm-1', plotId: 'plot-6', severity: 'warning', message: 'Soil moisture sensor on Plot 6 disconnected', time: '2026-11-17 12:00' },
  { id: 'al-4', farmId: 'farm-1', plotId: 'plot-3', severity: 'critical', message: 'Valve on Plot 3 not responding to commands', time: '2026-11-19 08:30' },
]

export const irrigationLog = [
  { id: 'cmd-1', time: '2026-11-19 09:10', plot: 'Plot 1', mode: 'manual', action: 'Started irrigation', by: 'Client' },
  { id: 'cmd-2', time: '2026-11-19 09:10', plot: 'Plot 5', mode: 'moisture-threshold', action: 'Auto-started (moisture below 35%)', by: 'System' },
  { id: 'cmd-3', time: '2026-11-19 07:40', plot: 'Plot 2', mode: 'duration', action: 'Ran for 15 minutes, then stopped', by: 'Member' },
  { id: 'cmd-4', time: '2026-11-18 18:05', plot: 'Plot 3', mode: 'manual', action: 'Stopped irrigation', by: 'Client' },
]

export function getFarmById(id) {
  return farms.find((f) => f.id === id)
}

export function getPlotsByFarm(farmId) {
  return plots.filter((p) => p.farmId === farmId)
}

export function getDevicesByFarm(farmId) {
  return devices.filter((d) => d.farmId === farmId)
}

export function getAlertsByFarm(farmId) {
  return alerts.filter((a) => a.farmId === farmId)
}
