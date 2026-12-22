/**
 * A failure in words. Some network errors carry no message (an aborted or refused gRPC call),
 * so their name, code and cause are used instead of an empty line.
 */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  if (error.message !== '') return error.message;
  const code = (error as { code?: unknown }).code;
  const cause = error.cause instanceof Error ? `: ${describeError(error.cause)}` : '';
  return `${error.name}${typeof code === 'string' || typeof code === 'number' ? ` ${code}` : ''} without a message${cause}`;
}
