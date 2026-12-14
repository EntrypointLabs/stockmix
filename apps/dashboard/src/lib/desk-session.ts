import { getAccount } from "./desk-db";
import { demoAccountsAllowed } from "./privy-server";

/** The account behind a session cookie. Password accounts count only where they are allowed. */
export function sessionAccount(token?: string) {
  const user = getAccount(token);
  return user?.password !== "privy" && !demoAccountsAllowed() ? null : user;
}
