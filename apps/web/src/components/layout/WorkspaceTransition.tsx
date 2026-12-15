import { Suspense, useCallback, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { Mark } from '../primitives/Mark';

const WALK_DURATION = 560;

function WorkspaceReady({ onReady }: { onReady: () => void }) {
  useLayoutEffect(onReady, [onReady]);
  return null;
}

export function WorkspaceTransition({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [walkFinished, setWalkFinished] = useState(false);
  const markReady = useCallback(() => setReady(true), []);

  useEffect(() => {
    const timer = window.setTimeout(() => setWalkFinished(true), WALK_DURATION);
    return () => window.clearTimeout(timer);
  }, []);

  return <>
    <Suspense fallback={<div className="sr-only" role="status">Opening workspace</div>}>
      {children}
      <WorkspaceReady onReady={markReady} />
    </Suspense>
    {(!ready || !walkFinished) && (
      <div className="workspace-transition" data-ready={ready} aria-hidden="true">
        <div className="workspace-transition-track" style={{ animationDuration: `${WALK_DURATION}ms` }}>
          <Mark walking />
        </div>
      </div>
    )}
  </>;
}
