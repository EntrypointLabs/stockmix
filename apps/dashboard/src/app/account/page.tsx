import { Signup } from "@/components/signup-flow";
import { privySettings } from "@/lib/privy-server";

export const instant = false;

export default async function Page({ searchParams }: PageProps<"/account">) {
  const query = await searchParams;
  const next = typeof query.next === "string" && /^\/(?:create|portfolio|creator|profile|transfer|orders|i\/[\w-]+)(?:[?#]|$)/.test(query.next)
    ? query.next : "/portfolio";
  const settings = privySettings();
  return <Signup key={next} next={next} appId={settings.configured ? settings.appId : ""} />;
}
