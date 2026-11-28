"use client";

import { useEffect, useMemo, useRef, useState } from "react";

const SEVERITY = {
  CRITICAL: { label: "Critical", color: "#f87171", bg: "rgba(248,113,113,0.12)", rank: 4 },
  HIGH: { label: "High", color: "#f87171", bg: "rgba(248,113,113,0.12)", rank: 3 },
  MEDIUM: { label: "Medium", color: "#fbbf24", bg: "rgba(251,191,36,0.12)", rank: 2 },
  LOW: { label: "Low", color: "#96ACE0", bg: "rgba(150,172,224,0.12)", rank: 1 },
};

const CATEGORY_LABELS = {
  SECURITY: "Security",
  PERFORMANCE: "Performance",
  CODE_QUALITY: "Code quality",
  EDGE_CASE: "Edge case",
  BEST_PRACTICE: "Best practice",
};

const ROW_STYLES = {
  add: { backgroundColor: "rgba(52,211,153,0.1)", color: "#d1fae5" },
  del: { backgroundColor: "rgba(248,113,113,0.1)", color: "rgba(254,202,202,0.8)" },
  ctx: { color: "rgba(255,255,255,0.6)" },
  hunk: { backgroundColor: "rgba(150,172,224,0.05)", color: "rgba(150,172,224,0.7)" },
  meta: { color: "rgba(255,255,255,0.3)", fontStyle: "italic" },
};

const MARKERS = { add: "+", del: "-", ctx: " ", hunk: "", meta: "" };

// Turns a GitHub patch into rows. Line numbers follow the NEW file,
// using the same rules as annotatePatch.js on the server.
function parsePatch(patch) {
  const lines = patch.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();

  const rows = [];
  let newLine = 0;

  for (const raw of lines) {
    const hunk = raw.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);

    if (hunk) {
      newLine = parseInt(hunk[1], 10);
      rows.push({ type: "hunk", text: raw, line: null });
    } else if (raw.startsWith("\\")) {
      rows.push({ type: "meta", text: raw, line: null });
    } else if (raw.startsWith("-")) {
      rows.push({ type: "del", text: raw.slice(1), line: null });
    } else if (raw.startsWith("+")) {
      rows.push({ type: "add", text: raw.slice(1), line: newLine });
      newLine++;
    } else {
      rows.push({ type: "ctx", text: raw.slice(1), line: newLine });
      newLine++;
    }
  }

  return rows;
}

function RateButton({ label, active, color, onClick, up = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      title={label}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: "30px",
        height: "30px",
        padding: 0,
        borderRadius: "6px",
        border: `1px solid ${active ? color : "rgba(255,255,255,0.2)"}`,
        backgroundColor: active ? `${color}22` : "transparent",
        color: active ? color : "#9ca3af",
        cursor: "pointer",
      }}
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {up ? (
          <path d="M7 11v8a1 1 0 0 1 -1 1h-2a1 1 0 0 1 -1 -1v-7a1 1 0 0 1 1 -1h3a4 4 0 0 0 4 -4v-1a2 2 0 0 1 4 0v5h3a2 2 0 0 1 2 2l-1 5a2 3 0 0 1 -2 2h-7a3 3 0 0 1 -3 -3" />
        ) : (
          <path d="M7 13v-8a1 1 0 0 0 -1 -1h-2a1 1 0 0 0 -1 1v7a1 1 0 0 0 1 1h3a4 4 0 0 1 4 4v1a2 2 0 0 0 4 0v-5h3a2 2 0 0 0 2 -2l-1 -5a2 3 0 0 0 -2 -2h-7a3 3 0 0 0 -3 3" />
        )}
      </svg>
    </button>
  );
}

function FindingCard({ finding, indented = true, width = 0 }) {
  const [copied, setCopied] = useState(false);
  const severity = SEVERITY[finding.severity] ?? SEVERITY.LOW;

  // 1 = helpful, -1 = not helpful, 0 = no vote. The server sends the current user's vote with the finding.
  const [rating, setRating] = useState(finding.feedback?.[0]?.value ?? 0);

  async function rate(value) {
    const previous = rating;
    const next = previous === value ? 0 : value; // clicking the same button again removes the vote

    setRating(next); // show it immediately, and undo it if saving fails

    try {
      const response = await fetch(`/api/findings/${finding.id}/feedback`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ value: next }),
      });

      if (!response.ok) throw new Error("Could not save your vote.");
    } catch (err) {
      console.error(err);
      setRating(previous);
    }
  }

  async function copyFix() {
    try {
      await navigator.clipboard.writeText(finding.suggestedCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      console.error("Copy failed:", err);
    }
  }

  const location =
    finding.startLine && finding.endLine && finding.endLine !== finding.startLine
      ? `lines ${finding.startLine}-${finding.endLine}`
      : finding.startLine
        ? `line ${finding.startLine}`
        : "whole file";

  return (
    <div
      id={finding.id ? `finding-${finding.id}` : undefined}
      style={{
        scrollMarginTop: "140px",
        margin: indented ? "8px 16px 8px 88px" : "8px 16px",
        // Pinned to the visible area, so the card stays readable while long code lines scroll sideways.
        ...(indented && width ? { position: "sticky", left: "88px", width: `${width}px` } : {}),
        boxSizing: "border-box",
        padding: "16px",
        border: `1px solid ${severity.color}66`,
        backgroundColor: "#0f0f12",
        fontFamily: "system-ui, sans-serif",
        whiteSpace: "normal",
      }}
    >
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "12px" }}>
        <span
          style={{
            padding: "2px 10px",
            borderRadius: "999px",
            fontSize: "11px",
            textTransform: "uppercase",
            letterSpacing: "0.12em",
            color: severity.color,
            backgroundColor: severity.bg,
          }}
        >
          {severity.label}
        </span>

        <span style={{ fontSize: "11px", color: "#6b7280" }}>
          {CATEGORY_LABELS[finding.category] ?? finding.category} · {location}
        </span>
      </div>

      {finding.title && (
        <p style={{ margin: "12px 0 0", fontSize: "14px", fontWeight: 500, color: "#ffffff" }}>
          {finding.title}
        </p>
      )}

      <p style={{ margin: "8px 0 0", fontSize: "14px", lineHeight: 1.6, color: "rgba(255,255,255,0.7)" }}>
        {finding.message}
      </p>

      {finding.suggestedCode && (
        <div style={{ marginTop: "12px" }}>
          <pre
            style={{
              margin: 0,
              padding: "8px 12px",
              overflowX: "auto",
              borderLeft: "1px solid rgba(52,211,153,0.5)",
              backgroundColor: "rgba(52,211,153,0.1)",
              fontFamily: "monospace",
              fontSize: "12px",
              lineHeight: 1.6,
              color: "#d1fae5",
            }}
          >
            {finding.suggestedCode}
          </pre>

          <button
            type="button"
            onClick={copyFix}
            style={{
              marginTop: "8px",
              padding: "6px 12px",
              border: "1px solid rgba(255,255,255,0.2)",
              backgroundColor: "transparent",
              color: "#d1d5db",
              fontSize: "12px",
              cursor: "pointer",
            }}
          >
            {copied ? "Copied" : "Copy fix"}
          </button>
        </div>
      )}

      {finding.id && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            marginTop: "14px",
            paddingTop: "12px",
            borderTop: "1px solid rgba(255,255,255,0.08)",
          }}
        >
          <span style={{ marginRight: "4px", fontSize: "12px", color: "#6b7280" }}>Was this helpful?</span>
          <RateButton label="Helpful" up active={rating === 1} color="#34d399" onClick={() => rate(1)} />
          <RateButton label="Not helpful" active={rating === -1} color="#f87171" onClick={() => rate(-1)} />
        </div>
      )}
    </div>
  );
}

export default function DiffViewer({ patch, findings = [], hideFileLevel = false }) {
  const rows = useMemo(() => parsePatch(patch), [patch]);

  // Width of the visible code area, used to size the finding cards.
  const scrollRef = useRef(null);
  const [viewWidth, setViewWidth] = useState(0);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const update = () => setViewWidth(el.clientWidth);
    update();

    const observer = new ResizeObserver(update);
    observer.observe(el);

    return () => observer.disconnect();
  }, []);

  const cardWidth = viewWidth ? Math.max(300, viewWidth - 104) : 0;

  // Group findings by the line they should appear under, and mark highlighted lines.
  const { byLine, highlight, fileLevel } = useMemo(() => {
    const visibleLines = new Set(rows.filter((r) => r.line != null).map((r) => r.line));
    const byLine = new Map();
    const highlight = new Map();
    const fileLevel = [];

    for (const finding of findings) {
      const start = finding.startLine;
      const end = finding.endLine ?? start;

      // No usable line number: show it at the top of the file instead.
      if (!start || !visibleLines.has(end)) {
        fileLevel.push(finding);
        continue;
      }

      byLine.set(end, [...(byLine.get(end) ?? []), finding]);

      const severity = SEVERITY[finding.severity] ?? SEVERITY.LOW;
      for (let n = start; n <= end; n++) {
        const current = highlight.get(n);
        if (!current || severity.rank > current.rank) highlight.set(n, severity);
      }
    }

    return { byLine, highlight, fileLevel };
  }, [rows, findings]);

  return (
    <div style={{ fontFamily: "monospace", fontSize: "13px", lineHeight: 1.8 }}>
      {!hideFileLevel && fileLevel.length > 0 && (
        <div style={{ padding: "8px 0", borderBottom: "1px solid rgba(255,255,255,0.1)" }}>
          {fileLevel.map((finding, index) => (
            <FindingCard key={finding.id ?? index} finding={finding} indented={false} />
          ))}
        </div>
      )}

      <div
        ref={scrollRef}
        style={{
          overflowX: "auto",
          padding: "8px 0",
          scrollbarWidth: "thin",
          scrollbarColor: "rgba(255,255,255,0.25) transparent",
        }}
      >
        <div style={{ minWidth: "max-content" }}>
          {rows.map((row, index) => {
            const mark = row.line != null ? highlight.get(row.line) : null;
            const inlineFindings = row.line != null ? byLine.get(row.line) : null;

            return (
              <div key={index}>
                <div
                  style={{
                    display: "flex",
                    paddingRight: "24px",
                    whiteSpace: "pre",
                    ...ROW_STYLES[row.type],
                    ...(mark
                      ? { borderLeft: `2px solid ${mark.color}`, backgroundColor: mark.bg }
                      : { borderLeft: "2px solid transparent" }),
                  }}
                >
                  <span
                    style={{
                      width: "48px",
                      flexShrink: 0,
                      paddingRight: "12px",
                      textAlign: "right",
                      color: "rgba(255,255,255,0.25)",
                      userSelect: "none",
                    }}
                  >
                    {row.line ?? ""}
                  </span>

                  <span
                    style={{
                      width: "24px",
                      flexShrink: 0,
                      textAlign: "center",
                      color: "rgba(255,255,255,0.3)",
                      userSelect: "none",
                    }}
                  >
                    {MARKERS[row.type]}
                  </span>

                  <span>{row.text}</span>
                </div>

                {inlineFindings?.map((finding, i) => (
                  <FindingCard key={finding.id ?? i} finding={finding} width={cardWidth} />
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}