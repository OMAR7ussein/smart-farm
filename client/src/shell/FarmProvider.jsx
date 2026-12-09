import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { api } from '../api/client'
import { useAuth } from '../auth/AuthProvider'

// Which farm the app is showing, and whether the website is read-only for
// this user (expired subscription). A Client or Member has exactly one farm;
// the Owner and Admins pick one (remembered on this device).
const FarmContext = createContext(null)
const KEY = 'sf.farm'

export function FarmProvider({ children }) {
  const { user } = useAuth()
  const [farms, setFarms] = useState(null)
  const [selectedId, setSelectedId] = useState(() => localStorage.getItem(KEY))
  const [subscription, setSubscription] = useState(null)

  const reloadFarms = useCallback(() => {
    return api('/farms')
      .then((d) => setFarms(d.farms))
      .catch(() => setFarms([]))
  }, [])

  const reloadSubscription = useCallback(() => {
    if (user?.role !== 'CLIENT' && user?.role !== 'MEMBER') return Promise.resolve()
    return api('/subscription')
      .then(setSubscription)
      .catch(() => {})
  }, [user?.role])

  useEffect(() => {
    if (!user) return
    reloadFarms()
    reloadSubscription()
  }, [user, reloadFarms, reloadSubscription])

  const value = useMemo(() => {
    const list = farms ?? []
    const farm = list.find((f) => f.id === selectedId) ?? list[0] ?? null
    return {
      farms: list,
      loading: farms === null,
      farm,
      selectFarm(id) {
        localStorage.setItem(KEY, id)
        setSelectedId(id)
      },
      reloadFarms,
      subscription,
      readOnly: Boolean(subscription?.status?.readOnly),
      reloadSubscription,
    }
  }, [farms, selectedId, reloadFarms, subscription, reloadSubscription])
  return <FarmContext.Provider value={value}>{children}</FarmContext.Provider>
}

export function useFarm() {
  return useContext(FarmContext)
}
