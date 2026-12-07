import Link from "next/link";
import { CreateAccess } from "@/components/create-access";
import { Composer } from "@/components/composer";
import { ManualBuilder } from "@/components/manual-builder";
import { PromptBox } from "@/components/prompt-box";
import { RemixBuilder } from "@/components/remix-builder";
import { Tray } from "@/components/ui";
import { EXAMPLE_PROMPTS } from "@/lib/examples";
import { getStocks } from "@/lib/stocks";

export const instant = false;

export default async function Page({ searchParams }: PageProps<"/create">) {
  const { q, mode, remix } = await searchParams;
  const remixId = typeof remix === "string" && /^[\w-]{1,120}$/.test(remix) ? remix : null;
  const query = typeof q === "string" ? q.trim().slice(0, 1200) : "";
  const describe = !remixId && (Boolean(query) || mode === "prompt");
  const stocks = !describe || query ? await getStocks() : null;

  return (
    <div className="pt-4">
      <nav aria-label="Breadcrumb" className="mb-4 flex items-center gap-2 text-[13px] font-medium text-ink-3">
        <Link href="/explore" className="hover:text-ink">Explore</Link>
        <span aria-hidden>›</span>
        <span className="text-ink">{remixId ? "Remix" : "New index"}</span>
      </nav>

      <h1 className="sr-only">{remixId ? "Remix an index" : "Create an index"}</h1>
      {!remixId && (
        <nav aria-label="Creation method" className="mb-6 flex flex-wrap gap-1">
          <ModeLink href="/create" selected={!describe}>Build manually</ModeLink>
          <ModeLink href="/create?mode=prompt" selected={describe}>Describe an index</ModeLink>
        </nav>
      )}

      <div className="lg:min-h-[600px]">
        <CreateAccess>
        {!stocks ? <DescribeEntry /> : remixId ? <RemixBuilder stocks={stocks} id={remixId} /> : describe ? (
          <Composer key={query} stocks={stocks} query={query} />
        ) : <ManualBuilder stocks={stocks} />}
        </CreateAccess>
      </div>
    </div>
  );
}

function DescribeEntry() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
      <Tray label="Your strategy">
        <div className="space-y-3 p-4 sm:p-5">
          <p className="text-sm text-ink-2">
            Describe what to include, what to leave out, and any limits for the basket.
          </p>
          <PromptBox />
        </div>
      </Tray>
      <Tray label="Example strategies">
        <ul className="divide-y divide-line">
          {EXAMPLE_PROMPTS.map((prompt) => (
            <li key={prompt}>
              <Link href={`/create?q=${encodeURIComponent(prompt)}`}
                className="flex items-center justify-between gap-3 px-4 py-3.5 text-sm text-ink-2 hover:bg-tray hover:text-ink sm:px-5">
                {prompt}
                <span aria-hidden>›</span>
              </Link>
            </li>
          ))}
        </ul>
      </Tray>
    </div>
  );
}

function ModeLink({ href, selected, children }: { href: string; selected: boolean; children: string }) {
  return <Link href={href} scroll={false} aria-current={selected ? "page" : undefined}
    className={`rounded-full px-3 py-2 text-sm font-semibold ${selected ? "bg-ink text-paper" : "text-ink-2 hover:bg-tray hover:text-ink"}`}>
    {children}
  </Link>;
}
