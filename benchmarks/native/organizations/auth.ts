import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import { organization } from 'better-auth/plugins/organization'
import { adminAc, defaultAc, memberAc } from 'better-auth/plugins/organization/access'
import type { Post } from '../services'
import { inviteTargets } from './policy'

export function organizationOptions(db: D1Database, origin: string, post: Post) {
  return {
    plugins: [
      organization({
        creatorRole: 'admin',
        roles: {
          admin: adminAc,
          manager: inviteTargets.manager.length ? defaultAc.newRole({ invitation: ['create'] }) : memberAc,
          member: memberAc,
        },
        organizationHooks: {
          // Better Auth logs and swallows errors from its background email callback.
          // Await delivery here so a rejected send can be retried from the form.
          async afterCreateInvitation({ invitation: { email, id, role } }) {
            const url = origin + '/#invite=' + encodeURIComponent(id)
            const delivered = await post('/invitations', { email, url, role }, id).then(
              (response) => response.ok,
              () => false,
            )
            if (!delivered) {
              await db
                .prepare("UPDATE invitation SET status = 'canceled' WHERE id = ? AND status = 'pending'")
                .bind(id)
                .run()
              throw new APIError('BAD_GATEWAY', { message: 'Invitation delivery failed' })
            }
          },
        },
      }),
    ],
    hooks: {
      // Check before Better Auth's resend path too. A manager must never be
      // able to resend a pending manager invitation by asking for "member".
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== '/organization/invite-member') return
        const session = await getSessionFromCtx(ctx)
        if (!session) throw new APIError('UNAUTHORIZED')
        const { organizationId, role, resend } = ctx.body ?? {}
        if (typeof organizationId !== 'string' || typeof role !== 'string' || resend) {
          throw new APIError('FORBIDDEN')
        }
        const membership = await db
          .prepare('SELECT role FROM member WHERE organizationId = ? AND userId = ?')
          .bind(organizationId, session.user.id)
          .first<{ role: keyof typeof inviteTargets }>()
        if (!membership || !inviteTargets[membership.role]?.some((target) => target === role)) {
          throw new APIError('FORBIDDEN')
        }
      }),
    },
  }
}
