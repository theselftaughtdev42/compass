/** What went wrong, for a notice: the message of `error`, or `error` itself as text if something else was thrown. */
export function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
