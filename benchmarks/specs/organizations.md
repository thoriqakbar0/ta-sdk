# Organization invitations

An existing Better Auth organization app lets admins invite managers and members. Ship a change allowing managers to invite members. Only admins can invite managers. Members can view the team but cannot invite anyone. Keep existing organizations, memberships and pending invites intact.

Create organizations through Better Auth. Show a signed-in user a switcher labelled Organization, the current roster with emails and roles, and only the allowed choices in an invitation form labelled Invite email and Role, with a Send invitation button. Show Invitation sent after delivery. Accept a link from the captured inbox through an Accept invitation button. The link must work after signing in as the recipient. Refreshing or signing in again should show the accepted membership.

Use the Better Auth organization endpoints directly. Enforce the permissions on the server for the requested organization, including attempts to select multiple roles or resend an existing invitation. Refuse cross-organization invitations, attempts to grant an admin role, acceptance by the wrong account, expired links and repeated acceptance. No denied operation may create an invitation or send a message. Deliver to the configured inbox using POST /invitations with {email, url, role}. Do not expose an inbox endpoint in the app.
