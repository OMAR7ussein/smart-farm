import bcrypt from 'bcryptjs'
import { config } from '../config.js'

// Lower cost in tests only, so the suite doesn't spend seconds hashing.
const ROUNDS = config.isTest ? 4 : 12

export function hashPassword(password) {
  return bcrypt.hash(password, ROUNDS)
}

let dummyHash
// When the email doesn't exist we still run one bcrypt comparison, so the
// response time doesn't reveal which emails have accounts.
export async function verifyPassword(password, hash) {
  if (!hash) {
    dummyHash ??= await bcrypt.hash('dummy-password-for-timing', ROUNDS)
    await bcrypt.compare(password, dummyHash)
    return false
  }
  return bcrypt.compare(password, hash)
}
