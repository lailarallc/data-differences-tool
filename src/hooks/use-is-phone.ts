import { useEffect, useState } from "react";

/** True on a phone-width screen. Starts false so the first paint matches a computer. */
export function useIsPhone(): boolean {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    setPhone(window.matchMedia("(max-width: 640px)").matches);
  }, []);
  return phone;
}
