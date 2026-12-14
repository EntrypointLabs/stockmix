/** An error the server explained in words meant for the user. */
export class ServerError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}
