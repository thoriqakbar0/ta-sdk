import type { Operation } from './operation.ts'
import { isDenied, mayHaveRun, type Problem, problemFrom } from './problem.ts'
import type { Screen } from './screen.ts'
import { State } from './state.ts'

export interface RunState {
  readonly isBusy: boolean
  readonly problem: Problem | undefined
}

/** Runs one operation for one component, one call at a time. */
export class Runner {
  readonly state = new State<RunState>({ isBusy: false, problem: undefined })
  readonly #screen: Screen
  readonly #operation: Operation

  constructor(screen: Screen, operation: Operation) {
    this.#screen = screen
    this.#operation = operation
  }

  readonly run = async (input?: unknown): Promise<unknown> => {
    if (this.state.get().isBusy) return undefined
    this.state.set({ isBusy: true, problem: undefined })
    try {
      const result = await this.#operation(input)
      // Busy until the screen shows the change. A click before that would use an old revision.
      await this.#screen.showResultOf(this.#operation)
      return result
    } catch (error) {
      const problem = problemFrom(error)
      this.state.set({ isBusy: true, problem })
      if (mayHaveRun(problem)) await this.#screen.refresh()
      // The session may have ended, or the role changed.
      else if (isDenied(problem)) await this.#screen.session.read()
      return undefined
    } finally {
      this.state.set({ ...this.state.get(), isBusy: false })
    }
  }

  readonly clearProblem = (): void => this.state.set({ ...this.state.get(), problem: undefined })
}
