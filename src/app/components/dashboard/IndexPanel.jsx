"use client";

import { useEffect, useState } from "react";

function timeAgo(dateString) {
  if (!dateString) return null;

  const seconds = Math.floor((Date.now() - new Date(dateString).getTime()) / 1000);
  if (Number.isNaN(seconds)) return null;

  const units = [
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];

  for (const [name, size] of units) {
    const value = Math.floor(seconds / size);
    if (value >= 1) return `${value} ${name}${value > 1 ? "s" : ""} ago`;
  }
  return "just now";
}

export default function IndexPanel({ owner, repo }) {
  const [status, setStatus] = useState(null); // { indexed, chunkCount, commitSha, indexedAt }
  const [loading, setLoading] = useState(true);
  const [indexing, setIndexing] = useState(false);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  // Fetch inside the effect (like the Dashboard does). To reload after indexing, we bump refreshKey.
  useEffect(() => {
    let cancelled = false;

    async function fetchStatus() {
      try {
        const response = await fetch(`/api/repositories/${owner}/${repo}/index`);

        if (!response.ok) throw new Error("Could not load the index status.");

        const result = await response.json();

        if (!cancelled) {
          setStatus(result.data);
          setError("");
        }
      } catch (err) {
        console.error(err);
        if (!cancelled) setError("Could not load the index status.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    fetchStatus();

    return () => {
      cancelled = true;
    };
  }, [owner, repo, refreshKey]);

  async function startIndexing() {
    setError("");
    setIndexing(true);

    try {
      const response = await fetch(`/api/repositories/${owner}/${repo}/index`, {
        method: "POST",
      });

      const result = await response.json().catch(() => null);

      if (!response.ok || !result?.success) {
        throw new Error(result?.error || "Indexing failed. Please try again.");
      }

      setRefreshKey((key) => key + 1);
    } catch (err) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Indexing failed. Please try again.");
    } finally {
      setIndexing(false);
    }
  }

  const indexed = Boolean(status?.indexed);

  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "16px 24px",
        marginBottom: "40px",
        padding: "20px 24px",
        border: "1px solid rgba(255,255,255,0.1)",
        backgroundColor: "#0b0b0d",
      }}
    >
      <div style={{ flex: "1 1 320px", minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <span
            aria-hidden="true"
            style={{
              width: "8px",
              height: "8px",
              borderRadius: "50%",
              backgroundColor: indexing ? "#96ACE0" : indexed ? "#34d399" : "#6b7280",
            }}
          />
          <p
            style={{
              margin: 0,
              fontFamily: "monospace",
              fontSize: "10px",
              textTransform: "uppercase",
              letterSpacing: "0.2em",
              color: "#96ACE0",
            }}
          >
            Code context
          </p>
        </div>

        <p style={{ margin: "10px 0 0", fontSize: "14px", color: "#ffffff" }}>
          {loading
            ? "Checking index..."
            : indexing
              ? "Indexing: reading files and creating embeddings. This can take up to a minute."
              : indexed
                ? `Indexed · ${status.chunkCount} code chunks · commit ${String(status.commitSha).slice(0, 7)}${
                    status.indexedAt ? ` · ${timeAgo(status.indexedAt)}` : ""
                  }`
                : "Not indexed yet"}
        </p>

        <p style={{ margin: "6px 0 0", fontSize: "12px", lineHeight: 1.6, color: "#6b7280" }}>
          {indexed
            ? "PRISM can read the rest of this repository when it reviews a pull request. Re-index after your main branch changes."
            : "Index this repository so PRISM can see the rest of your code, not only the changed lines, when it reviews a pull request."}
        </p>

        {error && (
          <p
            style={{
              margin: "12px 0 0",
              paddingLeft: "12px",
              borderLeft: "1px solid rgba(248,113,113,0.5)",
              fontSize: "12px",
              lineHeight: 1.6,
              color: "#f87171",
            }}
          >
            {error}
          </p>
        )}
      </div>

      <button
        type="button"
        onClick={startIndexing}
        disabled={loading || indexing}
        style={{
          padding: "12px 22px",
          border: indexed ? "1px solid rgba(255,255,255,0.25)" : "1px solid #f2f2f2",
          backgroundColor: indexed ? "transparent" : "#f2f2f2",
          color: indexed ? "#f2f2f2" : "#0b0b0b",
          fontFamily: "monospace",
          fontSize: "12px",
          fontWeight: 700,
          textTransform: "uppercase",
          letterSpacing: "0.14em",
          whiteSpace: "nowrap",
          cursor: loading || indexing ? "not-allowed" : "pointer",
          opacity: loading || indexing ? 0.45 : 1,
        }}
      >
        {indexing ? "Indexing..." : indexed ? "Re-index" : "Index repository"}
      </button>
    </div>
  );
}