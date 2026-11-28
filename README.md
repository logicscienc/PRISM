# PRISM

**Continuous AI auditing for your pull requests.**

PRISM connects to your GitHub account, lets you pick any repository (public or private), and runs an AI code review on a pull request of your choice. Each finding points at the exact line of code, explains the problem, and, when it is safe, offers a fix. PRISM reads the rest of your repository too (RAG), so it reviews a change with real project context instead of guessing. When you are happy with a review, one click posts it to the pull request on GitHub, with comments on the exact lines and one-click suggestions.

> **Status:** under active development. The core flow works end to end. See the [Roadmap](#roadmap) for what is coming next.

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
5. **Run an analysis.** PRISM fetches the PR, filters out files not worth reviewing, finds related code in the index, and sends everything to OpenAI.
6. **Read the result:** findings appear directly under the lines they refer to, with a score, a summary, and the files PRISM used as context ("Context used"). Rate each finding with 👍 / 👎.
7. **Post to GitHub:** one click adds the review to the pull request as inline comments and suggestions.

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
4. **Retrieve:** at review time, the added code of the PR is embedded, and the closest chunks from the rest of the repository are found with cosine distance.
5. **Augment:** those chunks go into the prompt as read-only context. Every review saves which chunks it used, so the UI can show them.

---

## Features

- GitHub OAuth login, with the access token stored encrypted
- Browse all your repositories and their pull requests, with review scores in the list
- **Index repository:** one click builds a searchable index of your code, with status (chunks, commit, age)
- Code diff viewer with **findings shown inline under the exact lines**, and a **Copy fix** button
- **Post to GitHub:** one review on the pull request with a summary, a comment on each finding's exact line, and fixes as GitHub *suggestions* with an **Apply suggestion** button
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
- Smart file filtering before the AI call: lockfiles, images, binaries, build output and minified files are skipped
- Structured AI output validated with Zod
- Review history in PostgreSQL, with status tracking (`QUEUED`, `PROCESSING`, `COMPLETED`, `FAILED`)

---

## Tech stack

| Area | Technology |
| --- | --- |
| Framework | Next.js 16 (App Router), React 19 |
| Styling | Inline styles, GSAP |
| Database | PostgreSQL (Neon) with Prisma 7 and `pgvector` |
| AI | OpenAI (Responses API for reviews, `text-embedding-3-small` for embeddings) |
| Validation | Zod |
| GitHub | GitHub OAuth and REST API (pull request reviews, suggestions) |
| Auth / tokens | Cookie sessions, `jose` |

---

## Project structure

```
prisma/                 Database schema and migrations
src/
  app/                  Next.js routes and pages (dashboard, PRs, review, API routes)
  controllers/          Request logic
    pullRequest.controller.js      PR list, single PR, changed files
    review.controller.js           Start review, read review
    reviewProcessor.controller.js  The review pipeline (fetch, retrieve, prompt, AI, save)
    indexing.controller.js         Build and read the repository index
    postReview.controller.js       Post a review to the GitHub pull request
    feedback.controller.js         Save 👍 / 👎 votes on findings
  lib/
    ai/                 OpenAI client for reviews
    rag/                chunker, embeddings, GitHub file fetching, retrieval
    review/             File filter, prompt builder, schema, line annotation,
                        finding validation, score calculation, GitHub comment builder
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

# Add any session or token-encryption secrets your auth setup needs.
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

## Data model

- **User:** GitHub identity and encrypted access token
- **Session:** login sessions
- **Review:** one analysis run for a pull request (repo, PR number, model, status, timing, the reviewed commit, and whether it was posted to GitHub)
- **ReviewResult:** score, summary, and the context (retrieved chunks) used for a review
- **ReviewFinding:** an individual issue with severity, category, file, line range, message and suggested code
- **FindingFeedback:** one 👍 / 👎 vote per user per finding
- **CodeChunk:** a piece of repository code with its file path, line range, commit and embedding vector

---

## Known limitations

- **Large pull requests:** only the first 30 changed files are fetched, and there is no size limit on the prompt yet, so very big pull requests are costly and may review poorly.
- **Large repositories:** indexing is capped at 300 files and 1,500 chunks, taken in alphabetical order.
- **Broad permission:** OAuth with the `repo` scope can write to your repositories. Comments appear under your own GitHub account, not a bot. A GitHub App (narrow permissions, posts as a bot) is planned.
- Reviews and indexing run as background work inside the server process. This works locally but needs a job queue before deploying to serverless hosting.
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
- [x] 👍 / 👎 feedback on each finding
- [ ] Large pull request safety: fetch every page of changed files, size budgets, review the most important files first
- [ ] Deploy with a live demo, and a job queue for background review and indexing work
- [ ] Move from OAuth to a GitHub App (narrow permissions, posts as a bot), with webhooks that start reviews automatically
- [ ] Evaluation benchmark: pull requests with known bugs, to measure precision and recall
- [ ] Better retrieval: prefer related files from the same folder, chunk by function instead of fixed line windows
- [ ] Automatic re-indexing when the default branch changes

---

## Contributing

This is a personal learning project, but suggestions and issues are welcome.
