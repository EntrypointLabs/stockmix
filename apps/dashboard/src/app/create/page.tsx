import Link from "next/link";
import { CreateAccess } from "@/components/create-access";
import { Composer } from "@/components/composer";
import { ManualBuilder } from "@/components/manual-builder";
import { PromptBox } from "@/components/prompt-box";
import { RemixBuilder } from "@/components/remix-builder";
import { WIZARD_COLUMN } from "@/components/steps";
import { EXAMPLE_PROMPTS } from "@/lib/examples";
import { forPage, getStocks } from "@/lib/stocks";

export const instant = false;

export default async function Page({ searchParams }: PageProps<"/create">) {
  const { q, mode, remix } = await searchParams;
  const remixId = typeof remix === "string" && /^[\w-]{1,120}$/.test(remix) ? remix : null;
  const query = typeof q === "string" ? q.trim().slice(0, 1200) : "";
  const describe = !remixId && (Boolean(query) || mode === "prompt");
  const stocks = !describe || query ? forPage(await getStocks()) : null;

  return (
    <div className="pt-4">
      <h1 className="sr-only">{remixId ? "Remix an index" : "New index"}</h1>
      {!remixId && (
        <nav aria-label="Creation method" className={`${WIZARD_COLUMN} mb-6 flex flex-wrap gap-1`}>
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
    <div className={WIZARD_COLUMN}>
      <h2 className="text-xl font-semibold">Describe your index</h2>
      <p className="mt-1 text-sm text-ink-2">
        Say what to include, what to leave out, and any limits. We pick the stocks and weights, and you review them before publishing.
      </p>
      <div className="mt-4"><PromptBox /></div>
      <p className="mb-2 mt-8 text-[13px] font-medium text-ink-3">Or start from an example</p>
      <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-panel">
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
    </div>
  );
}

function ModeLink({ href, selected, children }: { href: string; selected: boolean; children: string }) {
  return <Link href={href} scroll={false} aria-current={selected ? "page" : undefined}
    className={`grid min-h-10 place-items-center rounded-full px-4 text-sm font-semibold ${selected ? "bg-ink text-paper" : "text-ink-2 hover:bg-tray hover:text-ink"}`}>
    {children}
  </Link>;
}
