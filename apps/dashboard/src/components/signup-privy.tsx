"use client";

import { PrivyProvider, useLoginWithEmail, useLoginWithOAuth, usePrivy } from "@privy-io/react-auth";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PRIVY_CONFIG } from "@/lib/privy-config";
import { useStore } from "@/lib/store";
import { SignupFlow, type SignupProps } from "./signup-flow";

export function PrivySignup({ appId, ...props }: SignupProps & { appId: string }) {
  return <PrivyProvider appId={appId} config={PRIVY_CONFIG}>
    <PrivyFlow {...props} />
  </PrivyProvider>;
}

function PrivyFlow(props: SignupProps) {
  const router = useRouter();
  const { ready, authenticated, getAccessToken, logout } = usePrivy();
  const { sendCode, loginWithCode } = useLoginWithEmail();
  const { initOAuth } = useLoginWithOAuth({ onError: () => setError("Social sign-in didn’t finish. Try again.") });
  const { ready: deskReady, account, transact } = useStore();
  const request = useRef(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!ready || !authenticated || !deskReady || account || request.current) return;
    request.current = true;
    void (async () => {
      try {
        const token = await getAccessToken();
        if (!token) throw new Error("Couldn’t get your Privy session.");
        await transact({ action: "privy-login", token });
        // A new account sets up its profile and wallet first.
        const fresh = useStore.getState().account?.onboarded === false;
        router.replace(fresh ? `/welcome?next=${encodeURIComponent(props.next)}` : props.next);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Couldn’t connect your account. Try again.");
      }
    })();
  }, [ready, authenticated, deskReady, account, getAccessToken, transact, router, props.next, attempt]);

  return <SignupFlow {...props} auth={{
    ready, finishing: ready && authenticated && !account,
    error,
    send: (email) => sendCode({ email }),
    verify: (code) => loginWithCode({ code }),
    oauth: async (provider) => { setError(""); await initOAuth({ provider }); },
    logout,
    retry: () => { request.current = false; setError(""); setAttempt((n) => n + 1); },
  }} />;
}
