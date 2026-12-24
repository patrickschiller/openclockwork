import { useState, useEffect } from 'react';
import type { Socket } from 'socket.io-client';
import { useQueryClient } from '@tanstack/react-query';
import { TOKEN_STORAGE_KEY } from '../api/client';
import { tokenChanged, readAccess } from '../api/browser-session';
import { useAuth } from './auth';
const readToken = () => readAccess(TOKEN_STORAGE_KEY);

// socket.io-client is heavy and only needed after the user has
// authenticated, so it gets loaded behind a dynamic import. That keeps
// the initial (unauthenticated) bundle lean for Lighthouse runs against
// the public landing page.

let sharedSocket: Socket | null = null;
let sharedToken: string | null = null;

function disposeSocket(): void {
  if (sharedSocket) {
    sharedSocket.removeAllListeners();
    sharedSocket.disconnect();
    sharedSocket = null;
    sharedToken = null;
  }
}

async function ensureSocket(token: string): Promise<Socket | null> {
  if (sharedSocket && sharedToken === token) return sharedSocket;
  disposeSocket();
  const { io } = await import('socket.io-client');
  if (readToken() !== token) return null;
  if (sharedSocket && sharedToken === token) return sharedSocket;
  sharedToken = token;
  sharedSocket = io({
    // The web container and any external reverse proxy forward WebSocket upgrades.
    transports: ['websocket'],
    auth: { token },
    reconnection: true,
  });
  return sharedSocket;
}

export function useRealtimeInvalidation() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    function changed() {
      disposeSocket();
      setRevision((old) => old + 1);
    }
    window.addEventListener(tokenChanged, changed);
    return () => window.removeEventListener(tokenChanged, changed);
  }, []);

  useEffect(() => {
    if (!user) {
      disposeSocket();
      return;
    }
    const token = readToken();
    if (!token) {
      disposeSocket();
      return;
    }

    let cancelled = false;
    let detach: (() => void) | undefined;

    ensureSocket(token).then((socket) => {
      if (cancelled || !socket) return;

      const onTransition = () => {
        qc.invalidateQueries({ queryKey: ['team-cockpit'] });
        qc.invalidateQueries({ queryKey: ['working-time-report'] });
        qc.invalidateQueries({ queryKey: ['absences'] });
        qc.invalidateQueries({ queryKey: ['requests'] });
        qc.invalidateQueries({ queryKey: ['request-time-entry-audit'] });
        qc.invalidateQueries({ queryKey: ['vacation-balance'] });
        qc.invalidateQueries({ queryKey: ['account'] });
      };
      const onTimeEntry = () => {
        qc.invalidateQueries({ queryKey: ['project-report'] });
        qc.invalidateQueries({ queryKey: ['team-cockpit'] });
        qc.invalidateQueries({ queryKey: ['working-time-report'] });
        qc.invalidateQueries({ queryKey: ['solo-times'] });
        qc.invalidateQueries({ queryKey: ['solo-report'] });
        qc.invalidateQueries({ queryKey: ['solo-summary'] });
        qc.invalidateQueries({ queryKey: ['solo-hints'] });
        qc.invalidateQueries({ queryKey: ['time-entries'] });
        qc.invalidateQueries({ queryKey: ['time-adjustment-targets'] });
        qc.invalidateQueries({ queryKey: ['time-entry-approvals'] });
        qc.invalidateQueries({ queryKey: ['time-entry-approval-history'] });
        qc.invalidateQueries({ queryKey: ['account'] });
        qc.invalidateQueries({ queryKey: ['violations'] });
      };
      const onProject = () => {
        qc.invalidateQueries({ queryKey: ['project-report'] });
        qc.invalidateQueries({ queryKey: ['time-entry-activity-options'] });
        qc.invalidateQueries({ queryKey: ['time-entries'] });
        qc.invalidateQueries({ queryKey: ['installation'] });
        qc.invalidateQueries({ queryKey: ['team-cockpit'] });
        qc.invalidateQueries({ queryKey: ['solo-projects'] });
        qc.invalidateQueries({ queryKey: ['solo-bookable'] });
        qc.invalidateQueries({ queryKey: ['solo-customers'] });
        qc.invalidateQueries({ queryKey: ['projects'] });
        qc.invalidateQueries({ queryKey: ['project-assignments'] });
        qc.invalidateQueries({ queryKey: ['bookable-projects'] });
      };
      socket.on('absence:changed', onTransition);
      socket.on('absence:created', onTransition);
      socket.on('absence:updated', onTransition);
      socket.on('absence:deleted', onTransition);
      socket.on('request:transitioned', onTransition);
      socket.on('time-entry:created', onTimeEntry);
      socket.on('time-entry:updated', onTimeEntry);
      socket.on('project:changed', onProject);
      detach = () => {
        socket.off('absence:changed', onTransition);
        socket.off('absence:created', onTransition);
        socket.off('absence:updated', onTransition);
        socket.off('absence:deleted', onTransition);
        socket.off('request:transitioned', onTransition);
        socket.off('time-entry:created', onTimeEntry);
        socket.off('time-entry:updated', onTimeEntry);
        socket.off('project:changed', onProject);
      };
    });

    return () => {
      cancelled = true;
      detach?.();
    };
  }, [qc, user, revision]);
}
