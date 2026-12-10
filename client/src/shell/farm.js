import { createContext, useContext } from 'react'

export const FarmContext = createContext(null)

export function useFarm() {
  return useContext(FarmContext)
}
