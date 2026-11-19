/** A catch handler that logs an error from the background script, labelled with what it was doing. */
export function logError(context: string) {
  return (error: unknown) => console.error(`[mutetabs] ${context}:`, error);
}
