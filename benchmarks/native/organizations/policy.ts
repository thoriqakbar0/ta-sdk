type Role = 'admin' | 'manager' | 'member'

// Single-role invitations only. The server and the invitation form read this table.
export const inviteTargets: Record<Role, readonly Role[]> = {
  admin: ['manager', 'member'],
  manager: ['member'],
  member: [],
}
