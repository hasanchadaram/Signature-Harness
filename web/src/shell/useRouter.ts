import { useCallback, useEffect, useState } from 'react';

function normalizeHash(rawHash: string): string {
  const cleaned = rawHash.replace(/^#/, '').trim();
  if (!cleaned) return '/chat';
  return cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
}

export interface UseRouterResult {
  route: string;
  navigate: (nextRoute: string) => void;
}

export function useRouter(initialRoute?: string): UseRouterResult {
  const [route, setRoute] = useState<string>(() => {
    if (initialRoute) return initialRoute;
    return normalizeHash(window.location.hash);
  });

  useEffect(() => {
    const onHashChange = () => {
      setRoute(normalizeHash(window.location.hash));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = useCallback((nextRoute: string) => {
    const normalized = nextRoute.startsWith('/') ? nextRoute : `/${nextRoute}`;
    if (window.location.hash !== `#${normalized}`) {
      window.location.hash = `#${normalized}`;
    }
    setRoute(normalized);
  }, []);

  return { route, navigate };
}
