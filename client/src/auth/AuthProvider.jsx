import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { api, onSessionEnd, refreshSession, setAccessToken } from '../api/client'
import { useI18n } from '../i18n/I18nProvider'
import { useTheme } from '../theme/ThemeProvider'

// The signed-in user (from the server), sign-in / sign-out, and the user's
// language and theme, which follow the account across devices.
const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(undefined) // undefined = still checking the session
  const { setLanguage } = useI18n()
  const { setPreference } = useTheme()

  const adopt = useCallback(
    (u) => {
      setUser(u)
      if (u) {
        setLanguage(u.language)
        setPreference(u.theme)
      }
    },
    [setLanguage, setPreference],
  )

  useEffect(() => {
    onSessionEnd(() => setUser(null))
    refreshSession().then((data) => adopt(data?.user ?? null))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const value = useMemo(
    () => ({
      user,
      loading: user === undefined,
      async login(email, password) {
        const data = await api('/auth/login', { method: 'POST', body: { email, password }, retry: false })
        setAccessToken(data.accessToken)
        adopt(data.user)
        return data.user
      },
      /** Signs in with a session the server just started (accepting an invite). */
      startSession(data) {
        setAccessToken(data.accessToken)
        adopt(data.user)
      },
      async logout() {
        await api('/auth/logout', { method: 'POST', retry: false }).catch(() => {})
        setAccessToken(null)
        setUser(null)
      },
      async changePassword(currentPassword, newPassword) {
        const data = await api('/me/password', { method: 'POST', body: { currentPassword, newPassword } })
        setAccessToken(data.accessToken)
        setUser(data.user)
      },
      /** Name or notification settings of the signed-in user. */
      async updateMe(patch) {
        const data = await api('/me', { method: 'PATCH', body: patch })
        setUser(data.user)
        return data.user
      },
      /** Language / theme: applied at once, saved to the account when signed in. */
      async savePreference(patch) {
        if (patch.language) setLanguage(patch.language)
        if (patch.theme) setPreference(patch.theme)
        if (user && !user.mustChangePassword) {
          const data = await api('/me', { method: 'PATCH', body: patch }).catch(() => null)
          if (data) setUser(data.user)
        }
      },
    }),
    [user, adopt, setLanguage, setPreference],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  return useContext(AuthContext)
}
