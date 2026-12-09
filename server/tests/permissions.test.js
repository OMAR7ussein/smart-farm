import { describe, expect, it } from 'vitest'
import {
  canAccessFarm,
  canManageSubscriptions,
  canManageUser,
  canViewAudit,
  canControlWholeFarm,
  canEditFarmSettings,
  canSeePlot,
  canViewDevices,
  plotPermissions,
  creatableRoles,
  hasPlotPermission,
} from '../src/auth/permissions.js'

const farmA = { id: 'farm-a', active: true }
const farmB = { id: 'farm-b', active: true }
const owner = { id: 'o', role: 'OWNER' }
const admin = { id: 'a1', role: 'ADMIN' }
const admin2 = { id: 'a2', role: 'ADMIN' }
const clientA = { id: 'cA', role: 'CLIENT', farmId: farmA.id, farm: farmA }
const clientB = { id: 'cB', role: 'CLIENT', farmId: farmB.id, farm: farmB }
const plot1 = { id: 'p1', farmId: farmA.id }
const plot2 = { id: 'p2', farmId: farmA.id }
const plotB = { id: 'pb', farmId: farmB.id }
const memberA = {
  id: 'mA',
  role: 'MEMBER',
  farmId: farmA.id,
  farm: farmA,
  viewDevices: false,
  plotAccess: [{ plotId: 'p1', viewReports: true, controlIrrigation: true, editPlots: false }],
}
const memberB = { id: 'mB', role: 'MEMBER', farmId: farmB.id, farm: farmB, plotAccess: [] }

describe('creatableRoles', () => {
  it('follows Owner > Admin > Client > Member', () => {
    expect(creatableRoles(owner)).toEqual(['ADMIN', 'CLIENT', 'MEMBER'])
    expect(creatableRoles(admin)).toEqual(['CLIENT', 'MEMBER'])
    expect(creatableRoles(clientA)).toEqual(['MEMBER'])
    expect(creatableRoles(memberA)).toEqual([])
  })
})

describe('canManageUser', () => {
  it('nobody can manage the Owner, including the Owner itself', () => {
    for (const actor of [owner, admin, clientA, memberA]) expect(canManageUser(actor, owner)).toBe(false)
  })
  it('only the Owner manages Admins', () => {
    expect(canManageUser(owner, admin)).toBe(true)
    expect(canManageUser(admin, admin2)).toBe(false)
    expect(canManageUser(clientA, admin)).toBe(false)
  })
  it('Admin manages Clients and Members on any farm', () => {
    expect(canManageUser(admin, clientB)).toBe(true)
    expect(canManageUser(admin, memberB)).toBe(true)
  })
  it('a Client manages only Members of their own farm', () => {
    expect(canManageUser(clientA, memberA)).toBe(true)
    expect(canManageUser(clientA, memberB)).toBe(false)
    expect(canManageUser(clientA, clientB)).toBe(false)
  })
  it('no one manages their own account through user management', () => {
    expect(canManageUser(admin, admin)).toBe(false)
    expect(canManageUser(clientA, clientA)).toBe(false)
  })
  it('Members manage nobody', () => {
    expect(canManageUser(memberA, memberB)).toBe(false)
  })
})

describe('farm access / tenant isolation', () => {
  it('Client and Member see only their own farm', () => {
    expect(canAccessFarm(clientA, farmA.id)).toBe(true)
    expect(canAccessFarm(clientA, farmB.id)).toBe(false)
    expect(canAccessFarm(memberA, farmB.id)).toBe(false)
  })
  it('a disabled farm locks out its Client and Members, not staff', () => {
    const disabled = { ...clientA, farm: { ...farmA, active: false } }
    expect(canAccessFarm(disabled, farmA.id)).toBe(false)
    expect(canAccessFarm(admin, farmA.id)).toBe(true)
  })
})

describe('hasPlotPermission (per plot)', () => {
  it('a Member only has what was granted on that plot', () => {
    expect(hasPlotPermission(memberA, plot1, 'viewReports')).toBe(true)
    expect(hasPlotPermission(memberA, plot1, 'controlIrrigation')).toBe(true)
    expect(hasPlotPermission(memberA, plot1, 'editPlots')).toBe(false)
    expect(hasPlotPermission(memberA, plot2, 'viewReports')).toBe(false)
  })
  it('never crosses farms, even with a forged plotAccess entry', () => {
    const forged = { ...memberA, plotAccess: [{ plotId: 'pb', viewReports: true, controlIrrigation: true, editPlots: true }] }
    expect(hasPlotPermission(forged, plotB, 'controlIrrigation')).toBe(false)
  })
  it('the farm Client and staff have every plot permission', () => {
    expect(hasPlotPermission(clientA, plot2, 'editPlots')).toBe(true)
    expect(hasPlotPermission(clientA, plotB, 'viewReports')).toBe(false)
    expect(hasPlotPermission(owner, plotB, 'controlIrrigation')).toBe(true)
  })
  it('rejects unknown permission names loudly', () => {
    expect(() => hasPlotPermission(clientA, plot1, 'deleteEverything')).toThrow()
  })
})

describe('other rules', () => {
  it('viewDevices is farm-wide for Members', () => {
    expect(canViewDevices(memberA, farmA.id)).toBe(false)
    expect(canViewDevices({ ...memberA, viewDevices: true }, farmA.id)).toBe(true)
    expect(canViewDevices({ ...memberA, viewDevices: true }, farmB.id)).toBe(false)
  })
  it('subscriptions: Owner always, Admin only when allowed', () => {
    expect(canManageSubscriptions(owner)).toBe(true)
    expect(canManageSubscriptions(admin)).toBe(false)
    expect(canManageSubscriptions({ ...admin, canManageSubscriptions: true })).toBe(true)
    expect(canManageSubscriptions({ ...clientA, canManageSubscriptions: true })).toBe(false)
  })
  it('audit log: staff everything, Client own farm, Member nothing', () => {
    expect(canViewAudit(admin, farmB.id)).toBe(true)
    expect(canViewAudit(clientA, farmA.id)).toBe(true)
    expect(canViewAudit(clientA, farmB.id)).toBe(false)
    expect(canViewAudit(memberA, farmA.id)).toBe(false)
  })
})

describe('plots visible to a user', () => {
  it('a Member sees only plots they have any access to; staff and the Client see all of their farm', () => {
    expect(canSeePlot(memberA, plot1)).toBe(true)
    expect(canSeePlot(memberA, plot2)).toBe(false)
    expect(canSeePlot(clientA, plot2)).toBe(true)
    expect(canSeePlot(clientA, plotB)).toBe(false)
    expect(canSeePlot(admin, plotB)).toBe(true)
    expect(plotPermissions(memberA, plot1)).toEqual({ viewReports: true, controlIrrigation: true, editPlots: false })
    expect(plotPermissions(clientA, plot2)).toEqual({ viewReports: true, controlIrrigation: true, editPlots: true })
  })

  it('farm-wide actions and settings: staff and the Client, never a Member', () => {
    expect(canControlWholeFarm(clientA, farmA.id)).toBe(true)
    expect(canControlWholeFarm(memberA, farmA.id)).toBe(false)
    expect(canControlWholeFarm(clientB, farmA.id)).toBe(false)
    expect(canEditFarmSettings(admin, farmB.id)).toBe(true)
    expect(canEditFarmSettings(memberA, farmA.id)).toBe(false)
  })
})
