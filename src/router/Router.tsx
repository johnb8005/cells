import React, { useState, useEffect, Suspense, lazy } from 'react';
import { Home } from './Home';
import './Router.css';

// Lazy load the apps for better performance
const SheetsApp = lazy(() => import('../App').then(m => ({ default: m.App })));
const DocsApp = lazy(() => import('../docs/DocsApp').then(m => ({ default: m.DocsApp })));

type Route = 'home' | 'cells' | 'docs';

function getRouteFromPath(path: string): Route {
  if (path.startsWith('/cells')) return 'cells';
  if (path.startsWith('/docs')) return 'docs';
  return 'home';
}

function LoadingSpinner() {
  return (
    <div className="loading-container">
      <div className="loading-spinner" />
      <p>Loading...</p>
    </div>
  );
}

export function Router() {
  const [route, setRoute] = useState<Route>(() => getRouteFromPath(window.location.pathname));

  useEffect(() => {
    const handlePopState = () => {
      setRoute(getRouteFromPath(window.location.pathname));
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = (path: string) => {
    window.history.pushState({}, '', path);
    setRoute(getRouteFromPath(path));
  };

  return (
    <Suspense fallback={<LoadingSpinner />}>
      {route === 'home' && <Home onNavigate={navigate} />}
      {route === 'cells' && <SheetsApp />}
      {route === 'docs' && <DocsApp />}
    </Suspense>
  );
}
