# PRISM

**Continuous AI auditing for your pull requests.**

PRISM connects to your GitHub account, lets you pick any repository (public or private), and runs an AI code review on a pull request of your choice. Each finding points at the exact line of code, explains the problem, and, when it is safe, offers a fix. PRISM reads the rest of your repository too (RAG), so it reviews a change with real project context instead of guessing. When you are happy with a review, one click posts it to the pull request on GitHub, with comments on the exact lines and one-click suggestions.

**Live demo:** [prism-iota-sand.vercel.app](https://prism-iota-sand.vercel.app)

**Demo video:** [Watch the full flow](https://drive.google.com/file/d/19CeoMnjet1h6SrvTRWzr9ANaiSdJAeKf/view?usp=sharing)

> The live demo is **invite-only**, because every review costs real money (OpenAI). If you would like to try it, open an issue or message me your GitHub username and I will add you. The video and the screenshots in this README show the full flow.

> **Status:** under active development. The core flow works end to end and is deployed. See the [Roadmap](#roadmap) for what is coming next.

---

## Why PRISM

Most AI code review tools are paid, and most only look at the changed lines. PRISM gives developers specific, line-level feedback for free, and it retrieves related code from the repository so suggestions use the functions and libraries your project really has.

---

## RAG: before and after

On the same pull request, the same code, only retrieval changed. This is the same bug (line 16, a route handler called like a normal function):

![Same bug, with and without RAG](docs/screenshots/rag-before-after.png)

Without RAG, the model could only guess how the existing function behaved. With RAG, it read the real controller and explained the exact crash. The full reviews:

| Without RAG | With RAG |
| --- | --- |
| ![Review without RAG](docs/screenshots/review-without-rag.png) | ![Review with RAG](docs/screenshots/review-with-rag.png) |

---

## How it works

1. **Connect GitHub** from the home page using GitHub OAuth.
2. **Dashboard:** see all your repositories, public and private.
3. **Pick a repository.** Optionally click **Index repository** so PRISM can read your code (see RAG below).
4. **Pick a pull request** to open the review page with the changed files and code diff.
5. **Run an analysis.** PRISM fetches every changed file, filters out files not worth reviewing, keeps the most important ones within a size budget, finds related code in the index, and sends everything to OpenAI.
6. **Read the result:** findings appear directly under the lines they refer to, with a score, a summary, how many files were covered, and the files PRISM used as context ("Context used"). Rate each finding with 👍 / 👎.
7. **Post to GitHub:** one click adds the review to the pull request as inline comments and suggestions. Findings you marked 👎 are left out, so you decide what appears under your name.

```mermaid
flowchart LR
    subgraph Index["Index (once per repository)"]
        A["GitHub repo files"] --> B["Chunk into ~40-line pieces"]
        B --> C["Embed with text-embedding-3-small"]
        C --> D[("PostgreSQL + pgvector")]
    end
    subgraph Review["Review a pull request"]
        E["PR diff"] --> F["Embed the added code"]
        F --> G["Similarity search"]
        D --> G
        G --> H["Prompt: diff + related code"]
        E --> H
        H --> I["OpenAI + Zod structured output"]
        I --> J["Validate lines and fixes"]
        J --> K["Calculate score, save findings"]
        K --> L["Post to GitHub: inline comments + suggestions"]
    end
```

---

## RAG (Retrieval-Augmented Generation)

1. **Chunk:** each code file is cut into overlapping pieces of about 40 lines, stored with its file path and line range.
2. **Embed:** each chunk becomes a 1536-number vector with OpenAI `text-embedding-3-small`.
3. **Store:** vectors live in the same PostgreSQL database, using the `pgvector` extension.
4. **Retrieve:** at review time, the added code of the PR is embedded, and the closest chunks from the rest of the repository are found with cosine distance. Chunks below a similarity threshold (0.5) are dropped, so unrelated code does not distract the model.
5. **Augment:** those chunks go into the prompt as read-only context. Every review saves which chunks it used, so the UI can show them.

---

## Features

- GitHub OAuth login, with the access token stored encrypted
- Browse all your repositories and their pull requests, with review scores in the list
- **Index repository:** one click builds a searchable index of your code, with status (chunks, commit, age)
- Code diff viewer with **findings shown inline under the exact lines**, and a **Copy fix** button
- **Post to GitHub:** one review on the pull request with a summary, a comment on each finding's exact line, and fixes as GitHub *suggestions* with an **Apply suggestion** button
  - findings you mark 👎 are left out of the post, and the review text says how many were left out
  - suggestions are re-indented to match the code they replace
  - posting is blocked if the pull request has new commits since the review (line numbers could be wrong)
  - the same review cannot be posted twice
  - if GitHub rejects an inline comment, everything is posted in the review text instead, so nothing is lost
- **👍 / 👎 feedback** on every finding, saved per user, so weak spots can be found from real votes
- **Context used:** see which files the AI read before writing the review
- Review panel with a score ring, severity counts, a clickable findings list, and the change compared to the previous review
- **Deterministic score:** calculated by code from the findings' severities, never guessed by the model, so the same findings always give the same score
- **Guardrails on AI output:**
  - line numbers are validated against the real diff
  - overly wide line ranges are narrowed
  - suggested fixes that could break the code (too long, or containing imports) are dropped
- **Large pull request safety:**
  - every page of changed files is fetched, not only the first 30
  - lockfiles, images, binaries, minified files and build or dependency folders are skipped at any depth, and each skipped file keeps a reason
  - a size budget (25 files, 12,000 characters per file, 60,000 in total) keeps the most important files first: code before docs and config, bigger changes first
  - the panel shows exactly what was covered, for example "Reviewed 25 of 40 changed files", with the skipped files and why
- **Cost guard** for a public demo:
  - an invite list of allowed GitHub usernames
  - a daily review limit per user (default 5 per 24 hours)
  - one review at a time per user
  - a cooldown on re-indexing the same repository
- Structured AI output validated with Zod
- Review history in PostgreSQL, with status tracking (`QUEUED`, `PROCESSING`, `COMPLETED`, `FAILED`)

---

## Tech stack

| Area | Technology |
| --- | --- |
| Framework | Next.js 16 (App Router), React 19 |
| Styling | Tailwind CSS 4 and inline styles, GSAP |
| Database | PostgreSQL (Neon) with Prisma 7 and `pgvector` |
| AI | OpenAI (Responses API for reviews, `text-embedding-3-small` for embeddings) |
| Validation | Zod |
| GitHub | GitHub OAuth and REST API (pull request reviews, suggestions) |
| Auth / tokens | Cookie sessions, `jose`, AES-encrypted GitHub tokens |
| Hosting | Vercel (serverless functions) |

---

## Project structure

```
prisma/                 Database schema and migrations
src/
  app/                  Next.js routes and pages (dashboard, PRs, review, API routes)
  controllers/          Request logic
    pullRequest.controller.js      PR list, single PR, changed files
    review.controller.js           Start review, read review
    reviewProcessor.controller.js  The review pipeline (fetch, filter, retrieve, prompt, AI, save)
    indexing.controller.js         Build and read the repository index
    postReview.controller.js       Post a review to the GitHub pull request
    feedback.controller.js         Save 👍 / 👎 votes on findings
  lib/
    ai/                 OpenAI client for reviews
    rag/                chunker, embeddings, GitHub file fetching, retrieval
    review/             File filter, size budget, paginated file fetching, prompt builder,
                        schema, line annotation, finding validation, score calculation,
                        GitHub comment builder
    limits.js           Invite list, daily review limit, re-index cooldown
    auth.js             Session handling
    github-auth.js      GitHub token handling
    prisma.js           Prisma client
```

> The layout may shift a little as the project grows.

---

## Getting started

### Prerequisites

- Node.js 20 or newer
- A PostgreSQL database with the `pgvector` extension (Neon and Supabase include it)
- A GitHub OAuth app (GitHub, Settings, Developer settings, OAuth Apps)
- An OpenAI API key

### Setup

```bash
git clone https://github.com/logicscienc/PRISM.git
cd PRISM
npm install
```

Create a `.env` file in the project root:

```env
DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/prism"

GITHUB_CLIENT_ID="your-github-oauth-client-id"
GITHUB_CLIENT_SECRET="your-github-oauth-client-secret"
GITHUB_CALLBACK_URL="http://localhost:3000/api/auth/github/callback"

OPENAI_API_KEY="your-openai-api-key"

# A long random secret used to encrypt GitHub tokens before they are stored
TOKEN_ENCRYPTION_KEY="a-long-random-secret"

# Optional: only these GitHub usernames can sign in (comma separated). Empty = everyone.
ALLOWED_GITHUB_LOGINS="your-github-username"

# Optional: reviews per user per 24 hours (default 5)
DAILY_REVIEW_LIMIT=5
```

Set the OAuth app's callback URL to the same value as `GITHUB_CALLBACK_URL`.

PRISM asks GitHub for the scopes `read:user user:email repo`. The `repo` scope is needed to list private repositories and to post reviews on pull requests. It is broad, so use PRISM with accounts and repositories you trust (see [Known limitations](#known-limitations)).

Run the migrations (they enable `pgvector` with `CREATE EXTENSION IF NOT EXISTS vector`), generate the Prisma client, and start the dev server:

```bash
npx prisma migrate dev
npx prisma generate
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), connect GitHub, open a repository, click **Index repository**, review a pull request, and click **Post to GitHub**.

---

## Deploying

PRISM is deployed on Vercel.

1. Import the repository into Vercel. The build command already runs `prisma generate && next build`, because the generated Prisma client is not stored in Git.
2. Add the environment variables above in the Vercel project settings. Use Neon's pooled connection string for `DATABASE_URL`.
3. Create a **separate GitHub OAuth app** for the live site, with the callback `https://YOUR-APP.vercel.app/api/auth/github/callback`, and use its client id and secret in Vercel.
4. Reviews run with Next.js `after()` and `maxDuration = 300`, so they finish after the response is sent, within the 300 second limit of a serverless function.

---

## Data model

- **User:** GitHub identity and encrypted access token
- **Session:** login sessions
- **Review:** one analysis run for a pull request (repo, PR number, model, status, timing, the reviewed commit, and whether it was posted to GitHub)
- **ReviewResult:** score, summary, the context (retrieved chunks) used for a review, and its coverage (files reviewed, skipped and why)
- **ReviewFinding:** an individual issue with severity, category, file, line range, message and suggested code
- **FindingFeedback:** one 👍 / 👎 vote per user per finding
- **CodeChunk:** a piece of repository code with its file path, line range, commit and embedding vector

---

## Known limitations

- **Invite-only demo:** the live site only lets approved GitHub usernames sign in, to protect the OpenAI budget.
- **Review size:** a review covers up to 25 files and 60,000 characters of diff, most important first. Anything left out is listed in the review panel. The diff screen shows up to 100 files.
- **Large repositories:** indexing is capped at 300 files and 1,500 chunks, taken in alphabetical order.
- **Broad permission:** OAuth with the `repo` scope can write to your repositories. Comments appear under your own GitHub account, not a bot. A GitHub App (narrow permissions, posts as a bot) is planned.
- **Long jobs:** reviews and indexing run inside one serverless function (up to 300 seconds). Work that takes longer would need a job queue.
- The index is a snapshot of the default branch at one commit. It must be re-indexed (manually, for now) after the code changes.
- Repository code and diffs are sent to OpenAI for embeddings and reviews.
- AI output varies between runs. The score is deterministic, but the set of findings can differ slightly.

---

## Roadmap

- [x] GitHub OAuth connection
- [x] Repository dashboard and pull request list
- [x] Diff viewer and AI review with structured (Zod) output
- [x] Review history in PostgreSQL
- [x] Line-accurate findings with inline fixes
- [x] **RAG for codebase context:** index with embeddings (pgvector), retrieve related code at review time
- [x] "Context used" shown for each review
- [x] Deterministic score and guardrails on AI output
- [x] Redesigned UI across the dashboard, pull request and review pages
- [x] **Post reviews to the pull request on GitHub** (inline comments with one-click suggestions)
- [x] 👍 / 👎 feedback on each finding, and findings marked 👎 are left out of the post
- [x] Large pull request safety: pagination, size budget, coverage shown in the UI
- [x] Cost guard: invite list, daily limit, one review at a time, re-index cooldown
- [x] **Deployed** on Vercel with a live demo and a demo video
- [ ] Move from OAuth to a GitHub App (narrow permissions, posts as a bot), with webhooks that start reviews automatically
- [ ] Evaluation benchmark: pull requests with known bugs, to measure precision and recall
- [ ] A separate "include in post" checkbox on each finding, so 👎 only means "not helpful"
- [ ] Better retrieval: prefer related files from the same folder, chunk by function instead of fixed line windows
- [ ] Automatic re-indexing when the default branch changes
- [ ] Job queue for work that takes longer than one serverless function

---

## Contributing

This is a personal learning project, but suggestions and issues are welcome.
