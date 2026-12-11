import { useEffect, useState } from 'react';
import api from '../api/client';

let known = 0;

/** The most guests any published stay takes (the top of every guest picker). */
export default function useGuestLimit(fallback = 16) {
  const [limit, setLimit] = useState(known || fallback);
  useEffect(() => {
    let alive = true;
    api
      .getGuestLimit()
      .then((data) => {
        const n = Number(data?.maxGuests) || 0;
        if (n > 0) {
          known = n;
          if (alive) setLimit(n);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return limit;
}
