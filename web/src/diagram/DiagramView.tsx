import React, { useEffect, useMemo, useState } from "react";
import mermaid from "mermaid";
import type { CodeMapManifest, Diagram, JumpTarget, ThemeMode } from "../types";
import { basename } from "../utils/fileTree";
import { getMermaidConfig, sanitizeDiagramSvg } from "./mermaidConfig";
import { DiagramCanvas, type NodePreviewInfo } from "./DiagramCanvas";
import {
  IconArrowUpRight,
  IconChevronDown,
  IconChevronRight,
  IconFile,
  IconPlay,
} from "../components/Icons";

interface DiagramViewProps {
  manifest: CodeMapManifest;
  theme: ThemeMode;
  onJump: (target: JumpTarget) => void;
  onStartTour: (tourId: string) => void;
}

let mermaidRenderCounter = 0;
const renderedSvgCache = new Map<string, string>();

const DiagramCard: React.FC<{
  diagram: Diagram;
  manifest: CodeMapManifest;
  theme: ThemeMode;
  onJump: (target: JumpTarget) => void;
  onStartTour: (tourId: string) => void;
}> = ({ diagram, manifest, theme, onJump, onStartTour }) => {
  const cacheKey = `${theme}\0${diagram.id}\0${diagram.content}`;
  const [svgHtml, setSvgHtml] = useState(() => renderedSvgCache.get(cacheKey) ?? "");
  const [error, setError] = useState<string | null>(null);
  const [showLinks, setShowLinks] = useState(false);

  useEffect(() => {
    const cached = renderedSvgCache.get(cacheKey);
    if (cached) {
      setError(null);
      setSvgHtml(cached);
      return;
    }

    let cancelled = false;
    setError(null);

    const renderMermaid = async () => {
      try {
        mermaid.initialize(getMermaidConfig(theme));
        const renderId = `cm_mmd_${++mermaidRenderCounter}`;
        const { svg } = await mermaid.render(renderId, diagram.content);
        const clean = sanitizeDiagramSvg(svg);
        renderedSvgCache.set(cacheKey, clean);
        if (!cancelled) setSvgHtml(clean);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      }
    };

    void renderMermaid();
    return () => {
      cancelled = true;
    };
  }, [cacheKey, diagram.content, theme]);

  const resolveNodePreview = useMemo(() => {
    return (_nodeKey: string, target?: JumpTarget): NodePreviewInfo | null => {
      if (!target) return null;
      const file = manifest.files.find((f) => f.path === target.file_path);
      if (!file) {
        return { title: target.file_path, meta: target.line ? `L${target.line}` : undefined };
      }
      const block = target.block_id
        ? file.blocks.find((b) => b.id === target.block_id)
        : undefined;
      if (block) {
        return {
          title: `${block.id} · ${block.title}`,
          meta: `${file.path} · L${block.start_line}–L${block.end_line}`,
          subtitle: block.summary.slice(0, 120),
        };
      }
      return {
        title: file.path,
        meta: [file.line_count ? `${file.line_count} 行` : undefined, `${file.blocks.length} 块`]
          .filter(Boolean)
          .join(" · "),
        subtitle: file.summary ?? "点击直达代码页",
      };
    };
  }, [manifest]);

  const linkedTour = diagram.tour_id
    ? manifest.tours.find((t) => t.id === diagram.tour_id)
    : undefined;

  return (
    <section className="cm-diagram-card">
      <div className="cm-diagram-card-head">
        <div className="cm-diagram-card-titles">
          <h3 className="cm-diagram-card-title">{diagram.title}</h3>
          {diagram.subtitle && <span className="cm-diagram-card-sub">{diagram.subtitle}</span>}
        </div>
        <div className="cm-diagram-card-actions">
          {diagram.file_path && (
            <button
              type="button"
              className="cm-quiet-btn"
              onClick={() => onJump({ file_path: diagram.file_path!, line: 1 })}
              title={`跳转到 ${diagram.file_path}`}
            >
              <IconFile size={12} />
              <span>{basename(diagram.file_path)}</span>
              <IconArrowUpRight size={11} />
            </button>
          )}
          {linkedTour && (
            <button
              type="button"
              className="cm-quiet-btn is-accent"
              onClick={() => onStartTour(linkedTour.id)}
            >
              <IconPlay size={11} />
              <span>导览 · {linkedTour.label}</span>
            </button>
          )}
        </div>
      </div>

      {error ? (
        <div className="cm-diagram-error">
          <div>图表渲染失败：{error}</div>
          <pre className="cm-diagram-fallback-pre">{diagram.content}</pre>
        </div>
      ) : svgHtml ? (
        <DiagramCanvas
          svgHtml={svgHtml}
          nodeLinks={diagram.node_links}
          resolveNodePreview={resolveNodePreview}
          onJump={onJump}
        />
      ) : (
        <div className="cm-diagram-loading">正在渲染图解…</div>
      )}

      {diagram.links && diagram.links.length > 0 && (
        <div className="cm-diagram-links-bar">
          <button
            type="button"
            className="cm-diagram-links-toggle"
            onClick={() => setShowLinks((s) => !s)}
          >
            {showLinks ? <IconChevronDown size={12} /> : <IconChevronRight size={12} />}
            <span>关联代码位置 ({diagram.links.length})</span>
          </button>
          {showLinks && (
            <div className="cm-diagram-links-list">
              {diagram.links.map((l, idx) => (
                <button
                  key={`${l.file_path}:${l.line}:${idx}`}
                  type="button"
                  className="cm-diagram-link-item"
                  onClick={() =>
                    onJump({
                      file_path: l.file_path,
                      block_id: l.block_id,
                      line: l.line,
                    })
                  }
                >
                  <span className="cm-diagram-link-label">{l.label}</span>
                  <span className="cm-diagram-link-loc">
                    {basename(l.file_path)}:L{l.line}
                  </span>
                  <IconArrowUpRight size={11} />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};

export const DiagramView: React.FC<DiagramViewProps> = ({
  manifest,
  theme,
  onJump,
  onStartTour,
}) => {
  return (
    <div className="cm-overview">
      <div className="cm-overview-inner">
        {manifest.diagrams.length === 0 ? (
          <div className="cm-empty-card">当前审查范围未附带图解，请切换到代码视图阅读。</div>
        ) : (
          <div className="cm-diagram-grid">
            {manifest.diagrams.map((d) => (
              <DiagramCard
                key={d.id}
                diagram={d}
                manifest={manifest}
                theme={theme}
                onJump={onJump}
                onStartTour={onStartTour}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
