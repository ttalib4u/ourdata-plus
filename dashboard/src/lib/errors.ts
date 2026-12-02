import { ApiError } from '../api/client';

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    const issue = err.issues[0];
    return issue ? issue.message : err.message;
  }
  return 'Could not reach the server. Check your connection and try again.';
}