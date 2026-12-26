import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Sink from 'effect/Sink'
import * as Stdio from 'effect/Stdio'
import * as Stream from 'effect/Stream'

const writeTo = (output: NodeJS.WriteStream) =>
  Sink.forEach((chunk: string | Uint8Array) =>
    Effect.callback<void>((resume) => {
      output.write(chunk, (error) => resume(error ? Effect.die(error) : Effect.void))
    }),
  )

/** This process's own input and output, so running a server needs no platform package. */
export const nodeStdio = Layer.sync(Stdio.Stdio, () =>
  Stdio.make({
    args: Effect.succeed(process.argv.slice(2)),
    stdin: Stream.orDie(Stream.fromAsyncIterable<Uint8Array, unknown>(process.stdin, (error) => error)),
    stdout: () => writeTo(process.stdout),
    stderr: () => writeTo(process.stderr),
  }),
)
