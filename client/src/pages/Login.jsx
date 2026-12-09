import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Leaf } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { Button } from '../components/ui/Button'

export function Login() {
  const { users, switchUser } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')

  function handleSubmit(e) {
    e.preventDefault()
    const match = users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase())
    if (!match || match.password !== password) {
      setError('Incorrect email or password.')
      return
    }
    if (match.active === false) {
      setError('This account has been disabled. Contact your platform admin.')
      return
    }
    switchUser(match.id)
    navigate('/')
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 font-sans">
      <div className="w-full max-w-[380px]">
        <div className="mb-8 flex flex-col items-center gap-2">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-sidebar">
            <Leaf size={22} className="text-accent-400" aria-hidden="true" />
          </div>
          <h1 className="font-display text-xl font-bold text-ink">Smart Farm</h1>
          <p className="text-sm text-muted">Sign in to your irrigation dashboard</p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-6 shadow-sm">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="email" className="text-xs font-semibold text-muted">
              Email
            </label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
              placeholder="you@smartfarm.app"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="password" className="text-xs font-semibold text-muted">
              Password
            </label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
              placeholder="••••••••"
            />
          </div>

          {error && <p className="text-xs font-medium text-danger-500">{error}</p>}

          <Button type="submit" className="mt-1 w-full">
            Sign in
          </Button>

          <p className="text-center text-xs text-muted">
            Demo accounts:
            <br />
            admin@smartfarm.app / admin123
            <br />
            client@smartfarm.app / client123
            <br />
            member@smartfarm.app / member123
          </p>
        </form>
      </div>
    </div>
  )
}
