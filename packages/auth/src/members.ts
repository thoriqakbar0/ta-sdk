/** One person of a workspace, with every role they have in it. */
export interface MemberRoles {
  readonly person: { readonly id: string; readonly name: string; readonly email: string }
  /** Their role in the whole workspace. Missing for somebody who has only roles in a branch, or none. */
  readonly role?: string
  /** Their roles in one branch, each only at the record `within` names and below it. */
  readonly branches: ReadonlyArray<{ readonly role: string; readonly within: string }>
}

/** Whose roles a change is about, who asks for it, and the roles that allow them to. */
export interface Change {
  readonly workspaceId: string
  readonly personId: string
  readonly callerId: string
  readonly allowedBy: ReadonlyArray<string>
}

type Row = Readonly<Record<string, string | null>>

/** What `DatabaseSync` of `node:sqlite` and a D1 binding have in common, and where they differ. */
interface Statement {
  readonly all: (...values: ReadonlyArray<string>) => ReadonlyArray<Row> | Promise<{ readonly results: ReadonlyArray<Row> }>
  readonly bind?: (...values: ReadonlyArray<string>) => Pick<Statement, 'all'>
}

/** The role that lets the caller ask for this, as the database has it at the moment of the change. */
const callerStillMay = `exists (
  select 1 from "member" as "caller"
  where "caller"."organizationId" = :workspace and "caller"."userId" = :caller
    and "caller"."role" in (select "value" from json_each(:allowedBy))
)`

const theirMember = `"member"."organizationId" = :workspace and "member"."userId" = :person`

/**
 * Reads and changes the roles of a workspace in SQL of our own, because Better Auth cannot check one row
 * and change another in one step. Each change is one statement that also asks whether the caller still
 * may. So when two owners remove each other, the second finds that they no longer do.
 *
 * `inTurn` waits until no transaction of Better Auth is open on the same connection, which could undo ours.
 */
export const memberRoles = (database: unknown, inTurn: <T>(work: () => Promise<T>) => Promise<T>) => {
  const { prepare } = Object(database) as { prepare?: (sql: string) => Statement }

  /** Runs one statement, inside `inTurn`. `:name` stands for a value, and D1 only takes them by place. */
  const runNow = async (sql: string, values: Readonly<Record<string, string>>) => {
    if (!prepare) throw new TypeError('Roles need a D1 binding, or `DatabaseSync` from node:sqlite.')
    const ordered: Array<string> = []
    const placed = sql.replace(/:(\w+)/g, (_, name: string) => {
      ordered.push(values[name]!)
      return '?'
    })
    const statement = prepare.call(database, placed)
    const answer = statement.bind ? await statement.bind(...ordered).all() : statement.all(...ordered)
    return 'results' in answer ? answer.results : (answer as ReadonlyArray<Row>)
  }
  const run: typeof runNow = (sql, values) => inTurn(() => runNow(sql, values))

  const valuesOf = ({ workspaceId, personId, callerId, allowedBy }: Change) => ({
    workspace: workspaceId,
    person: personId,
    caller: callerId,
    allowedBy: JSON.stringify(allowedBy),
  })

  return {
    /** Everybody in a workspace, by name. */
    list: async (workspaceId: string): Promise<ReadonlyArray<MemberRoles>> => {
      const rows = await run(
        `select "user"."id", "user"."name", "user"."email", "member"."role",
           "branchRole"."within", "branchRole"."role" as "branchRole"
         from "member"
         join "user" on "user"."id" = "member"."userId"
         left join "branchRole" on "branchRole"."memberId" = "member"."id"
         where "member"."organizationId" = :workspace
         order by "user"."name" collate nocase, "user"."id", "branchRole"."within"`,
        { workspace: workspaceId },
      )
      return [...Map.groupBy(rows, ({ id }) => id).values()].map((ofPerson) => {
        const { id, name, email, role } = ofPerson[0] as Readonly<Record<string, string>>
        const branches = ofPerson.flatMap(({ branchRole, within }) =>
          branchRole && within ? [{ role: branchRole, within }] : [],
        )
        return { person: { id: id!, name: name!, email: email! }, ...(role ? { role } : {}), branches }
      })
    },

    /** Changes the role in the whole workspace. `false` when the caller may not, or the person is no member. */
    give: async (change: Change, role: string): Promise<boolean> => {
      const given = await run(
        `update "member" set "role" = :role
         where ${theirMember} and ${callerStillMay}
         returning "id"`,
        { ...valuesOf(change), role },
      )
      return given.length > 0
    },

    /** Gives or changes the role in one branch. `false` as for `give`. */
    giveWithin: async (change: Change, role: string, within: string): Promise<boolean> => {
      const given = await run(
        `insert into "branchRole" ("id", "memberId", "within", "role", "createdAt")
         select "member"."id" || ':' || :within, "member"."id", :within, :role, :now
         from "member" where ${theirMember} and ${callerStillMay}
         on conflict ("id") do update set "role" = excluded."role"
         returning "id"`,
        { ...valuesOf(change), role, within, now: new Date().toISOString() },
      )
      return given.length > 0
    },

    /** Takes back the role in one branch. `false` when the caller may not, or the person has none there. */
    removeWithin: async (change: Change, within: string): Promise<boolean> => {
      const gone = await run(
        `delete from "branchRole"
         where "within" = :within
           and "memberId" in (select "member"."id" from "member" where ${theirMember})
           and ${callerStillMay}
         returning "id"`,
        { ...valuesOf(change), within },
      )
      return gone.length > 0
    },

    /**
     * Ends the membership, and every role with it. `false` as for `give`, and when nobody else
     * in the workspace has one of the roles in `mustStay`.
     */
    remove: (change: Change, mustStay: ReadonlyArray<string>): Promise<boolean> =>
      inTurn(async () => {
        const [gone] = await runNow(
          `delete from "member"
           where ${theirMember} and ${callerStillMay}
             and ("member"."role" not in (select "value" from json_each(:mustStay)) or exists (
               select 1 from "member" as "other"
               where "other"."organizationId" = :workspace and "other"."userId" <> :person
                 and "other"."role" in (select "value" from json_each(:mustStay))
             ))
           returning "id"`,
          { ...valuesOf(change), mustStay: JSON.stringify(mustStay) },
        )
        if (!gone) return false
        // Foreign keys do this already, unless the app turned them off.
        await runNow(
          `delete from "branchRole"
           where "memberId" = :member and not exists (select 1 from "member" where "id" = :member)`,
          { member: gone['id']! },
        )
        return true
      }),
  }
}
