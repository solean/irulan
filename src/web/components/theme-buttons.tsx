import { Monitor, Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTheme } from "../hooks/use-theme";

const options = [
  { value: "system", label: "Use system theme", Icon: Monitor },
  { value: "light", label: "Use light mode", Icon: Sun },
  { value: "dark", label: "Use dark mode", Icon: Moon },
] as const;

export function ThemeButtons({ inMenu = false, showLabels = false }: { inMenu?: boolean; showLabels?: boolean }) {
  const { themePreference, setThemePreference } = useTheme();
  return (
    <div aria-label="Appearance" className="app-menu-theme-toggle" role="group">
      {options.map(({ value, label, Icon }) => {
        const selected = themePreference === value;
        return (
          <button
            {...(inMenu
              ? { role: "menuitemradio", "aria-checked": selected }
              : { "aria-pressed": selected })}
            aria-label={label}
            className={cn("app-menu-theme-button", selected && "active")}
            key={value}
            onClick={() => setThemePreference(value)}
            title={label}
            type="button"
          >
            <Icon aria-hidden="true" />
            {showLabels && (value === "system" ? "System" : value === "light" ? "Light" : "Dark")}
          </button>
        );
      })}
    </div>
  );
}
