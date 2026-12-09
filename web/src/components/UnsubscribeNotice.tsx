import type { SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { unsubscribe, UNSUBSCRIBE_TOKEN, type UnsubscribeResult } from '../account/unsubscribe';

const MESSAGE: Record<'used' | 'invalid' | 'error', string> = {
  used: 'This unsubscribe link was already used. No more emails for that place.',
  invalid: 'This unsubscribe link is not valid. Sign in under Email alerts to manage your places.',
  error: 'Could not unsubscribe right now. Try the link again in a minute.',
};

/** Handles ?unsubscribe=<token> links from alert emails; no sign-in needed. */
export function UnsubscribeNotice({ load, token = UNSUBSCRIBE_TOKEN }: { load: () => Promise<SupabaseClient | null>; token?: string | null }) {
  const [result, setResult] = useState<UnsubscribeResult | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (!token) return;
    let alive = true;
    void load().then(async (client) => {
      if (client && alive) {
        const r = await unsubscribe(client, token);
        if (alive) setResult(r);
      }
    });
    return () => {
      alive = false;
    };
  }, [load, token]);

  if (!token || hidden) return null;
  return (
    <div className="toast" role="status">
      <p>{result === null ? 'Unsubscribing…' : result.ok ? `Done. You won't get more emails for ${result.place}.` : MESSAGE[result.reason]}</p>
      {result && <button className="btn quiet" onClick={() => setHidden(true)}>Close</button>}
    </div>
  );
}
