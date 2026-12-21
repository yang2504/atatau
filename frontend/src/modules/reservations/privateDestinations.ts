import { useEffect, useState } from "react";
import { api, today } from "../../lib/api";

export type PrivateDestination = {
  unit_id: number;
  room_id: number;
  owner_id: number;
  guest_name: string;
  free_pax: number;
};

export function usePrivateDestinations(id: number, day: string, end: string, enabled = true) {
  const key = enabled && day >= today() && end > day ? `/reservations/${id}/private-destinations?day=${day}&end=${end}` : "";
  const [result, setResult] = useState<{ key: string; places: PrivateDestination[] }>();
  useEffect(() => {
    if (!key) return;
    let current = true;
    api<PrivateDestination[]>(key).then(
      (places) => { if (current) setResult({ key, places }); },
      () => { if (current) setResult({ key, places: [] }); },
    );
    return () => { current = false; };
  }, [key]);
  return result?.key === key ? result.places : [];
}
