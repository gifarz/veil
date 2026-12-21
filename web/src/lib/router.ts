import { useEffect, useState } from "react";

export type AppRoute =
  | { page: "home" }
  | { page: "markets" }
  | { page: "market-detail"; marketId: number }
  | { page: "shield" }
  | { page: "portfolio" }
  | { page: "create" }
  | { page: "privacy" };

export function parseHash(rawHash: string): AppRoute {
  const cleaned = rawHash.replace(/^#\/?/, "").replace(/\/+$/, "");
  if (!cleaned || cleaned === "home") return { page: "home" };
  if (cleaned === "markets") return { page: "markets" };
  if (cleaned.startsWith("markets/")) {
    const id = parseInt(cleaned.slice("markets/".length), 10);
    if (!Number.isNaN(id) && id >= 0) {
      return { page: "market-detail", marketId: id };
    }
    return { page: "markets" };
  }
  if (cleaned === "shield") return { page: "shield" };
  if (cleaned === "portfolio") return { page: "portfolio" };
  if (cleaned === "create") return { page: "create" };
  if (cleaned === "privacy") return { page: "privacy" };
  return { page: "home" };
}

export function routeToHash(route: AppRoute): string {
  switch (route.page) {
    case "home":
      return "#/";
    case "markets":
      return "#/markets";
    case "market-detail":
      return `#/markets/${route.marketId}`;
    case "shield":
      return "#/shield";
    case "portfolio":
      return "#/portfolio";
    case "create":
      return "#/create";
    case "privacy":
      return "#/privacy";
  }
}

export function useHashRouter(): [AppRoute, (next: AppRoute) => void] {
  const [route, setRoute] = useState<AppRoute>(() =>
    typeof window !== "undefined" ? parseHash(window.location.hash) : { page: "home" }
  );

  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseHash(window.location.hash));
      window.scrollTo({ top: 0, behavior: "smooth" });
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const navigate = (next: AppRoute) => {
    const hash = routeToHash(next);
    if (window.location.hash !== hash) {
      window.location.hash = hash;
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
    setRoute(next);
  };

  return [route, navigate];
}
