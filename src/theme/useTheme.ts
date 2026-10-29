import { useState, useEffect } from "react";
import { themeStore } from "./themeStore";

export function useTheme() {
  const [theme, setTheme] = useState(themeStore.getTheme());
  const [resolvedTheme, setResolvedTheme] = useState(
    themeStore.getResolvedTheme(),
  );

  useEffect(() => {
    return themeStore.subscribe((newTheme, newResolved) => {
      setTheme(newTheme);
      setResolvedTheme(newResolved);
    });
  }, []);

  return {
    theme,
    resolvedTheme,
    setTheme: (t: "light" | "dark" | "system") => themeStore.setTheme(t),
    toggleTheme: () => themeStore.toggleTheme(),
    isDark: resolvedTheme === "dark",
  };
}
