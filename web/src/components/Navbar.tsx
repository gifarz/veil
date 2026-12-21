import { useEffect, useState } from "react";
import { House, List, X, Wallet } from "@phosphor-icons/react";
import { shortAddr } from "../config/contracts";
import { BrandMark } from "./BrandMark";
import type { AppRoute } from "../lib/router";

interface Props {
  route: AppRoute;
  isSim: boolean;
  connected: boolean;
  address: string | null;
  onNavigate: (next: AppRoute) => void;
  onToggleMode: () => void;
  onConnect: () => void;
}

const LINKS: { page: AppRoute["page"]; label: string; route: AppRoute }[] = [
  { page: "home", label: "Home", route: { page: "home" } },
  { page: "markets", label: "Markets", route: { page: "markets" } },
  { page: "shield", label: "Shield", route: { page: "shield" } },
  { page: "portfolio", label: "Portfolio", route: { page: "portfolio" } },
  { page: "create", label: "Create", route: { page: "create" } },
  { page: "privacy", label: "Privacy", route: { page: "privacy" } },
];

export function Navbar({
  route,
  isSim,
  connected,
  address,
  onNavigate,
  onToggleMode,
  onConnect,
}: Props) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const isActive = (page: AppRoute["page"]) => {
    if (page === "markets" && route.page === "market-detail") return true;
    return route.page === page;
  };

  const go = (next: AppRoute) => {
    setMenuOpen(false);
    onNavigate(next);
  };

  return (
    <>
      <header
        className={`v-header ${scrolled ? "is-scrolled" : ""} ${
          route.page !== "home" ? "is-subpage" : ""
        }`}
      >
        <div className="v-nav-inner">
          <button
            type="button"
            className="v-brand"
            onClick={() => go({ page: "home" })}
            aria-label="Veil home"
          >
            <BrandMark size={28} />
            <span>Veil</span>
          </button>

          <nav className="v-nav-links" aria-label="Primary pages">
            {LINKS.map((item) => {
              const active = isActive(item.page);
              return (
                <button
                  key={item.page}
                  type="button"
                  className={`v-nav-link ${active ? "is-active" : ""}`}
                  onClick={() => go(item.route)}
                  aria-current={active ? "page" : undefined}
                >
                  {item.page === "home" && (
                    <span className="v-home-dot" aria-hidden="true">
                      <House size={12} weight="fill" />
                    </span>
                  )}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="v-nav-actions">
            <button
              type="button"
              className="v-mode-pill"
              onClick={onToggleMode}
              title="Switch between live BSC Testnet and interactive browser demo"
            >
              <span className={`status-dot ${isSim ? "demo" : "live"}`} />
              {isSim ? "Demo" : "Chain 97"}
            </button>

            <button
              type="button"
              className="btn btn-pill btn-white btn-sm"
              style={{ padding: "8px 16px" }}
              onClick={onConnect}
            >
              <Wallet size={14} weight="bold" />
              {connected && address ? shortAddr(address) : "Connect"}
            </button>

            <button
              type="button"
              className="v-burger"
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
            >
              {menuOpen ? <X size={18} /> : <List size={18} />}
            </button>
          </div>
        </div>
      </header>

      <div className={`v-mobile-menu ${menuOpen ? "is-open" : ""}`} aria-hidden={!menuOpen}>
        {LINKS.map((item) => (
          <button
            key={item.page}
            type="button"
            className={`v-nav-link ${isActive(item.page) ? "is-active" : ""}`}
            style={{ width: "100%", justifyContent: "flex-start", fontSize: 15, padding: "11px 14px" }}
            onClick={() => go(item.route)}
          >
            {item.label}
          </button>
        ))}

        <div style={{ height: 1, background: "rgba(255,255,255,0.08)", margin: "6px 0" }} />

        <button
          type="button"
          className="btn btn-pill btn-glass"
          style={{ width: "100%" }}
          onClick={() => {
            onToggleMode();
            setMenuOpen(false);
          }}
        >
          <span className={`status-dot ${isSim ? "demo" : "live"}`} />
          {isSim ? "Switch to live Chain 97" : "Switch to interactive demo"}
        </button>
      </div>
    </>
  );
}
