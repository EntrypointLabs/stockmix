import { NextResponse, type NextRequest } from "next/server";
import { networkOf } from "@/lib/agent-api";
import { agentDeployment } from "@/lib/agent-chain";
import { agentGuide } from "@/lib/agent-guide";
import { limited, linker } from "@/lib/agent-http";

export function GET(request: NextRequest) {
  const blocked = limited(request, "read");
  if (blocked) return blocked;
  return new NextResponse(agentGuide(linker(request)(""), networkOf(agentDeployment.chainId)), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=300, s-maxage=3600" },
  });
}
