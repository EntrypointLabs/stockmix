import { Signup } from "@/components/signup-flow";
import { safeNext } from "@/lib/next-path";
import { privySettings } from "@/lib/privy-server";

export const instant = false;

export default async function Page({ searchParams }: PageProps<"/account">) {
  const query = await searchParams;
  const next = safeNext(query.next);
  const settings = privySettings();
  return <Signup key={next} next={next} appId={settings.configured ? settings.appId : ""} />;
}
