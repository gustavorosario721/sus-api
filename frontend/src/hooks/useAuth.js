import { useEffect, useState } from 'react';
import { supabase } from '../supabase.js';
export function useAuth() {
  const [user, setUser] = useState(null);
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return undefined;
    }
    let active = true;
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      const nextSession = error ? null : data.session || null;
      setSession(nextSession);
      setUser(nextSession?.user || null);
      setLoading(false);
    }).catch(() => {
      if (active) {
        setSession(null);
        setUser(null);
        setLoading(false);
      }
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => {
      if (!active) return;
      setSession(next || null);
      setUser(next?.user || null);
      setLoading(false);
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);
  return { user, session, loading };
}
