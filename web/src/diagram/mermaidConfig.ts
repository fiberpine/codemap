import DOMPurify from "dompurify";
import type { ThemeMode } from "../types";

export function getMermaidConfig(mode: ThemeMode) {
  const isDark = mode === "dark";
  return {
    startOnLoad: false,
    securityLevel: "strict" as const,
    look: "neo" as const,
    theme: "base" as const,
    htmlLabels: false,
    flowchart: {
      curve: "basis" as const,
      nodeSpacing: 40,
      rankSpacing: 52,
      htmlLabels: false,
      padding: 16,
      useMaxWidth: false,
    },
    class: {
      htmlLabels: false,
      useMaxWidth: false,
    },
    sequence: {
      mirrorActors: false,
      actorMargin: 46,
      messageMargin: 34,
      boxMargin: 10,
      boxTextMargin: 6,
      noteMargin: 12,
      messageAlign: "center" as const,
      useMaxWidth: false,
    },
    themeVariables: {
      fontFamily:
        "-apple-system, BlinkMacSystemFont, 'Inter', 'PingFang SC', 'Microsoft YaHei', sans-serif",
      fontSize: "13px",
      primaryColor: isDark ? "#161b22" : "#ffffff",
      primaryTextColor: isDark ? "#e6edf3" : "#1f2328",
      primaryBorderColor: isDark ? "#30363d" : "#cbd5e1",
      secondaryColor: isDark ? "#1c2128" : "#f8fafc",
      secondaryTextColor: isDark ? "#c9d1d9" : "#334155",
      secondaryBorderColor: isDark ? "#30363d" : "#e2e8f0",
      tertiaryColor: isDark ? "#12171e" : "#f8fafc",
      tertiaryTextColor: isDark ? "#9198a1" : "#475569",
      tertiaryBorderColor: isDark ? "#2b313a" : "#e2e8f0",
      lineColor: isDark ? "#6e7681" : "#64748b",
      edgeLabelBackground: isDark ? "#0d1117" : "#ffffff",
      clusterBkg: isDark ? "rgba(148, 163, 184, 0.045)" : "rgba(241, 245, 249, 0.72)",
      clusterBorder: isDark ? "#30363d" : "#cbd5e1",
      titleColor: isDark ? "#c9d1d9" : "#334155",
      actorBkg: isDark ? "#161b22" : "#ffffff",
      actorBorder: isDark ? "#3b82f6" : "#94a3b8",
      actorTextColor: isDark ? "#e6edf3" : "#1f2328",
      actorLineColor: isDark ? "#30363d" : "#cbd5e1",
      signalColor: isDark ? "#8b949e" : "#475569",
      signalTextColor: isDark ? "#e6edf3" : "#1f2328",
      labelBoxBkgColor: isDark ? "#161b22" : "#f1f5f9",
      labelBoxBorderColor: isDark ? "#30363d" : "#cbd5e1",
      labelTextColor: isDark ? "#c9d1d9" : "#334155",
      loopTextColor: isDark ? "#9198a1" : "#475569",
      activationBkgColor: isDark ? "#1e3a5f" : "#dbeafe",
      activationBorderColor: isDark ? "#58a6ff" : "#2563eb",
      noteBkgColor: isDark ? "#2d230e" : "#fefce8",
      noteBorderColor: isDark ? "#ca8a04" : "#eab308",
      noteTextColor: isDark ? "#fde68a" : "#854d0e",
      classText: isDark ? "#e6edf3" : "#1f2328",
    },
  };
}

export function sanitizeDiagramSvg(rawSvg: string): string {
  return DOMPurify.sanitize(rawSvg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    ADD_ATTR: ["target", "dominant-baseline", "text-anchor", "marker-end", "marker-start"],
    FORBID_TAGS: [
      "script",
      "iframe",
      "object",
      "embed",
      "form",
      "input",
      "textarea",
      "foreignObject",
    ],
    FORBID_ATTR: [
      "onerror",
      "onload",
      "onclick",
      "onmouseover",
      "onmouseout",
      "onmouseenter",
      "onmouseleave",
      "onfocus",
      "onblur",
    ],
  });
}
