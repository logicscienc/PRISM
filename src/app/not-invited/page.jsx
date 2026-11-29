import Link from "next/link";

// Shown to GitHub accounts that are not on the invite list (ALLOWED_GITHUB_LOGINS).
export default function NotInvited() {
  return (
    <main
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px",
        backgroundColor: "#0a0a0a",
        color: "#ffffff",
      }}
    >
      <div style={{ maxWidth: "460px", textAlign: "center" }}>
        <p
          style={{
            margin: 0,
            fontFamily: "monospace",
            fontSize: "11px",
            textTransform: "uppercase",
            letterSpacing: "0.2em",
            color: "#96ACE0",
          }}
        >
          PRISM
        </p>

        <h1
          style={{
            margin: "20px 0 0",
            fontFamily: "var(--font-syne)",
            fontSize: "32px",
            fontWeight: 800,
            textTransform: "uppercase",
            letterSpacing: "0.04em",
          }}
        >
          Invite only for now
        </h1>

        <p style={{ margin: "20px 0 0", fontSize: "14px", lineHeight: 1.7, color: "#9ca3af" }}>
          PRISM is in a private preview. Your GitHub account is not on the list yet.
        </p>

        <Link
          href="/"
          style={{
            display: "inline-block",
            marginTop: "28px",
            padding: "12px 22px",
            border: "1px solid rgba(255,255,255,0.25)",
            color: "#f2f2f2",
            fontFamily: "monospace",
            fontSize: "12px",
            textTransform: "uppercase",
            letterSpacing: "0.14em",
            textDecoration: "none",
          }}
        >
          Back to home
        </Link>
      </div>
    </main>
  );
}