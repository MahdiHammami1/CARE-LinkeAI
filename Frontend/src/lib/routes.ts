import type { Role } from './types'

export function homeFor(role: Role) {
  return role === 'admin' ? '/admin' : `/${role}`
}
