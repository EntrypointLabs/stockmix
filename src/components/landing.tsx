"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

type Tone = "red" | "light" | "dark";

const MENU = [
  { label: "Explore indexes", href: "/explore", art: "index-basket" },
  { label: "Build an index", href: "/create", art: "index-allocation" },
  { label: "See an example index", href: "/i/robots-at-work", art: "index-allocation" },
  { label: "View your portfolio", href: "/portfolio", art: "index-basket" },
  { label: "Open Creator Studio", href: "/creator", art: "index-allocation" },
  { label: "Create an account", href: "/account?mode=register", art: "index-basket" },
];

type Scene = { tone: Tone; art: string; title: string; copy: string; action: string; href: string; card?: boolean };

const ALLOCATION: Scene = {
  tone: "light",
  art: "index-allocation",
  title: "Start with the stocks you’d own.",
  copy: "Robots at Work holds five robotics stocks, caps each company at 25% and keeps 5% in cash. Buy it and the full basket, with every weight and the reason for it, unlocks.",
  action: "See the example index",
  href: "/i/robots-at-work",
};

const TRADE: Scene = {
  tone: "dark",
  art: "index-trade",
  title: "One order. The whole basket.",
  copy: "See the rules, the number of stocks, the cash reserve and any creator fee before you buy. Buy or sell the index as a single position.",
  action: "See an index trade",
  href: "/i/robots-at-work",
  card: true,
};

const LATER_SCENES: Scene[] = [
  {
    tone: "light",
    art: "index-share",
    title: "Share an index with one link.",
    copy: "Publish your basket and send the link. Visitors see the rules, fee and performance; the full basket unlocks for the people who buy it, unless you make it public.",
    action: "Open a shared index",
    href: "/i/robots-at-work",
  },
  {
    tone: "light",
    art: "index-fees",
    title: "Earn when someone buys your index.",
    copy: "Set any purchase fee from 0% to 5%. At 0.5%, a $1,000 purchase credits the creator $5. Change it later in Creator Studio, with notice before any rise.",
    action: "Open Creator Studio",
    href: "/creator",
  },
  {
    tone: "dark",
    art: "index-rebalance",
    title: "The contract keeps the rules, not the creator.",
    copy: "Each index can live in a vault on Base. The basket and its rules can’t be changed after publishing, the only trade allowed is trimming a stock that has grown past its cap, and any holder can redeem for the underlying stocks at any time. It runs on the Base Sepolia testnet today.",
    action: "See the vault on an index",
    href: "/i/robots-at-work",
  },
  {
    tone: "light",
    art: "index-basket",
    title: "Find a basket you’d buy.",
    copy: "Explore sample indexes and community creations. Compare the rules, fees and performance, and buy one in a single order.",
    action: "Explore indexes",
    href: "/explore",
  },
];

const BUILDER_TILES = [
  { caption: "Pick stocks yourself or start with a theme", art: "index-basket" },
  { caption: "Review which stocks are available", art: "index-trade" },
  { caption: "Set weights and a cash reserve", art: "index-allocation" },
  { caption: "Approve the rules before you publish", art: "index-rebalance" },
];

const FOOTER_CARDS = [
  { title: "On-chain", copy: ["Rules enforced by", "a vault on Base"] },
  { title: "One order", copy: ["Buy or sell an", "entire index"] },
  { title: "One link", copy: ["Share the", "holdings and rules"] },
];

const FOOTER_LINKS = [
  { label: "Explore indexes", href: "/explore" },
  { label: "Build an index", href: "/create" },
  { label: "Sample index", href: "/i/robots-at-work" },
  { label: "Portfolio", href: "/portfolio" },
  { label: "Creator Studio", href: "/creator" },
  { label: "Create account", href: "/account?mode=register" },
  { label: "Sign in", href: "/account" },
  { label: "Terms", href: "/terms" },
  { label: "Privacy", href: "/privacy" },
];

const DISCLOSURES = [
  "Mandate runs on the Base Sepolia testnet. Vault tokens are test tokens with no value, and orders placed without a wallet use simulated balances.",
  "Sample index performance is illustrative. Demo results do not represent returns from live trading.",
];

const art = (name: string) => `/landing/${name}.webp`;

function Arrow({ diagonal = false }: { diagonal?: boolean }) {
  return (
    <svg className="l-arrow" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      {diagonal
        ? <path d="M2 10 10 2M3.5 2H10v6.5" stroke="currentColor" strokeWidth="1.3" />
        : <path d="M1 6h10M6.5 1.5 11 6l-4.5 4.5" stroke="currentColor" strokeWidth="1.3" />}
    </svg>
  );
}

function SceneSection({ scene }: { scene: Scene }) {
  return (
    <section className={`l-scene${scene.card ? " l-scene--card" : ""}`} data-tone={scene.tone} data-reveal>
      <div className="l-scene-art" aria-hidden="true">
        <Image src={art(scene.art)} alt="" width={940} height={940} sizes="(min-width: 1024px) 39vw, 84vw" />
      </div>
      <div className="l-scene-inner">
        <h2>{scene.title}</h2>
        <div className="l-scene-copy">
          <p>{scene.copy}</p>
          <Link href={scene.href} className="l-btn">{scene.action}</Link>
        </div>
      </div>
    </section>
  );
}

const WHEEL_QUIET_MS = 90;
const MIN_WHEEL_DELTA = 5;

/**
 * On desktop, one wheel gesture or key press moves exactly one section.
 * The footer is taller than the screen, so it scrolls freely once reached.
 */
function snapBetweenSections(root: HTMLElement) {
  const desktop = window.matchMedia("(min-width: 1024px)");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const stops = () => [...root.querySelectorAll<HTMLElement>(":scope > section, :scope > footer")].map((section) => section.offsetTop);
  let animation = 0;
  let animating = false;
  // A trackpad keeps sending shrinking wheel events after the fingers lift. Those must not start another move.
  let coasting = false;
  let lastWheelAt = 0;
  let lastWheelSize = 0;

  const glideTo = (target: number) => {
    if (reducedMotion.matches) {
      window.scrollTo(0, target);
      return;
    }
    const from = window.scrollY;
    const started = performance.now();
    const duration = Math.max(0.3, Math.min(2.5, Math.abs(target - from) / window.innerHeight)) * 1000;
    animating = true;
    coasting = true;
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - started) / duration));
      const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      window.scrollTo(0, from + (target - from) * eased);
      if (t < 1) animation = requestAnimationFrame(step);
      else animating = false;
    };
    cancelAnimationFrame(animation);
    animation = requestAnimationFrame(step);
  };

  const insideFooter = (direction: 1 | -1) => {
    const tops = stops();
    const footerTop = tops[tops.length - 1];
    const y = window.scrollY;
    return y > footerTop + 1 || (y >= footerTop - 1 && direction === 1);
  };

  const move = (direction: 1 | -1) => {
    const tops = stops();
    const y = window.scrollY;
    const current = tops.reduce((best, top, index) => (Math.abs(top - y) < Math.abs(tops[best] - y) ? index : best), 0);
    const target = tops[Math.max(0, Math.min(tops.length - 1, current + direction))];
    if (Math.abs(target - y) > 1) glideTo(target);
  };

  const snappingApplies = () => desktop.matches && document.body.style.overflow !== "hidden";

  const onWheel = (event: WheelEvent) => {
    if (!snappingApplies() || event.ctrlKey || Math.abs(event.deltaY) < Math.abs(event.deltaX)) return;
    const direction = event.deltaY > 0 ? 1 : -1;
    if (!animating && insideFooter(direction)) return;
    event.preventDefault();

    const size = Math.abs(event.deltaY);
    const now = performance.now();
    const freshGesture = now - lastWheelAt > WHEEL_QUIET_MS || size > lastWheelSize * 1.5 + MIN_WHEEL_DELTA;
    lastWheelAt = now;
    lastWheelSize = size;
    if (animating) return;
    if (coasting && freshGesture) coasting = false;
    if (coasting || size < MIN_WHEEL_DELTA) return;
    move(direction);
  };

  const onKey = (event: KeyboardEvent) => {
    if (!snappingApplies() || event.metaKey || event.ctrlKey || event.altKey) return;
    const onControl = event.target instanceof Element && event.target.closest("a, button, input, textarea, select");
    if (onControl && event.key === " ") return;
    const direction = ["ArrowDown", "PageDown", " "].includes(event.key) ? 1 : ["ArrowUp", "PageUp"].includes(event.key) ? -1 : 0;
    if (!direction || (!animating && insideFooter(direction))) return;
    event.preventDefault();
    if (!animating) move(direction);
  };

  window.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("keydown", onKey);
  return () => {
    cancelAnimationFrame(animation);
    window.removeEventListener("wheel", onWheel);
    window.removeEventListener("keydown", onKey);
  };
}

export function Landing({ fontClass }: { fontClass: string }) {
  const root = useRef<HTMLDivElement>(null);
  const [tone, setTone] = useState<Tone>("red");
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const node = root.current;
    if (!node) return;

    const tones = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setTone((entry.target as HTMLElement).dataset.tone as Tone);
        }
      },
      { rootMargin: "-50% 0px -50% 0px" },
    );
    node.querySelectorAll("[data-tone]").forEach((section) => tones.observe(section));

    const reveals = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) entry.target.toggleAttribute("data-inview", entry.isIntersecting);
      },
      { threshold: 0.45 },
    );
    node.querySelectorAll("[data-reveal]").forEach((section) => reveals.observe(section));

    const heroArt = node.querySelector<HTMLElement>(".l-hero-art");
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const progress = Math.min(1, window.scrollY / (window.innerHeight * 0.45));
        heroArt?.style.setProperty("--hero-progress", progress.toFixed(3));
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });

    const stopSnapping = snapBetweenSections(node);

    return () => {
      tones.disconnect();
      reveals.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      stopSnapping();
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  return (
    <div ref={root} className={`landing ${fontClass}`} data-tone={menuOpen ? "dark" : tone}>
      <header className="l-header">
        <Link href="/" className="l-logo" aria-label="Mandate home">
          <span className="l-logo-mark" aria-hidden="true" />
          Mandate
        </Link>
        <div className="l-actions">
          <Link href="/account?mode=register" className="l-pill l-pill--signup">Sign up <Arrow /></Link>
          <Link href="/account" className="l-pill l-pill--login">Log in</Link>
          <button
            type="button"
            className="l-menu-button"
            aria-expanded={menuOpen}
            aria-controls="landing-menu"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span /><span />
          </button>
        </div>
      </header>

      <nav id="landing-menu" className="l-menu" aria-label="Site" data-open={menuOpen || undefined} inert={!menuOpen}>
        <ul>
          {MENU.map((item) => (
            <li key={item.label}>
              <Link href={item.href} onClick={() => setMenuOpen(false)}>
                <Image src={art(item.art)} alt="" width={552} height={552} sizes="(min-width: 1024px) 20vw, 50vw" />
                <span>{item.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <section className="l-hero" data-tone="red">
        <div className="l-hero-inner">
          <div className="l-hero-headline">
            <p className="l-eyebrow">
              <Image src="/brand/base-square.svg" alt="" width={14} height={14} unoptimized />
              Stock indexes on Base
            </p>
            <h1>Stocks are taking a<br />new shape.</h1>
          </div>
          <div className="l-hero-art" aria-hidden="true">
            <Image src={art("index-basket")} alt="" width={1066} height={1066} sizes="(min-width: 1024px) 37vw, 81vw" preload />
          </div>
          <div className="l-hero-copy">
            <p>Pick the stocks you believe in, set their weights, and share them as one index. Nothing to install to try it.</p>
            <Link href="/create" className="l-btn l-btn--solid">Build your index <Arrow /></Link>
          </div>
        </div>
      </section>

      <SceneSection scene={ALLOCATION} />
      <SceneSection scene={TRADE} />

      <section className="l-builder" data-tone="dark" data-reveal>
        <div className="l-builder-inner">
          <div className="l-builder-head">
            <div>
              <h2>Build it your way.</h2>
              <p>Start with a theme or pick stocks yourself. Review the result and decide what to publish.</p>
            </div>
            <Link href="/create" className="l-btn">Open the builder</Link>
          </div>
          <ul className="l-builder-grid">
            {BUILDER_TILES.map((tile) => (
              <li key={tile.caption}>
                <div className="l-tile">
                  <Image src={art(tile.art)} alt="" width={510} height={510} sizes="(min-width: 1024px) 18vw, 40vw" />
                </div>
                <p>{tile.caption}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {LATER_SCENES.map((scene) => <SceneSection key={scene.title} scene={scene} />)}

      <footer className="l-footer" data-tone="dark">
        <div className="l-footer-inner">
          <div className="l-footer-lead">
            <h2>Make an index<br />of your own.</h2>
            <ul className="l-footer-cards">
              {FOOTER_CARDS.map((card) => (
                <li key={card.title} className="l-footer-card">
                  <h3>{card.title}</h3>
                  <p>{card.copy[0]} <br />{card.copy[1]}</p>
                </li>
              ))}
              <li>
                <Link href="/account?mode=register" className="l-footer-card l-footer-card--cta">
                  <h3>Get started</h3>
                  <Arrow diagonal />
                </Link>
              </li>
            </ul>
          </div>
          <div className="l-footer-info">
            <p>Mandate</p>
            <p>Stock indexes on <br />Base</p>
            <ul>
              {FOOTER_LINKS.map((link) => <li key={link.label}><Link href={link.href}>{link.label}</Link></li>)}
            </ul>
          </div>
          <div className="l-footer-disclosures">
            {DISCLOSURES.map((text) => <small key={text}>{text}</small>)}
          </div>
        </div>
      </footer>

      <Link href="/explore" className="l-floating">Explore stock indexes <Arrow /></Link>
    </div>
  );
}
