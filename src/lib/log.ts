/** A catch handler that logs an error, labelled with what it was doing. */
export function logError(context: string) {
  return (error: unknown) => console.error(`[mutetabs] ${context}:`, error);
}
