export const SESSION_COOKIE = "mandate_session";

const origin = (value: string | undefined, devPort: number) =>
  (value?.trim() || (process.env.NODE_ENV === "development" ? `http://localhost:${devPort}` : "")).replace(/\/+$/, "");

/** Empty when both apps are served from one domain, so links between them stay relative. */
export const WEB_URL = origin(process.env.NEXT_PUBLIC_WEB_URL, 3000);
export const DASHBOARD_URL = origin(process.env.NEXT_PUBLIC_DASHBOARD_URL, 3001);

export const webUrl = (path = "/") => `${WEB_URL}${path}`;
export const dashboardUrl = (path: string) => `${DASHBOARD_URL}${path}`;
