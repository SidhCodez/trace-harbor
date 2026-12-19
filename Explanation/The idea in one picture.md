# Trace harbor explained

Imagine you join a company and get handed a huge code-base with 2,000 files. You have two questions:

1. **"How is this thing organized?"** Which parts exist, and what depends on what?
2. **"Why is this code written like this?"** Why is there a strange workaround here? What broke in the past?

Trace Harbor answers both. Think of it as a **city map plus a city museum** for a code-base. The map shows the layout. The museum tells the stories behind the buildings.

## Feature 1: The map (new, small module)

**What the user sees:** They add a repository and get an architecture view: a diagram of the main parts (for example "login", "payments", "database layer"), arrows showing which parts use which, and a written "start here" guide for newcomers.

**How it works behind the scenes:**

1. The app downloads (clones) the repository once into a temporary folder.
2. It reads the files and finds the structure: folders, modules, which file imports which, and where the program starts (JavaScript/TypeScript and Python only for the MVP).
3. It builds a **dependency graph**, which is a list of "A depends on B" connections.
4. ==🔴An AI model reads this structure and writes the plain-English onboarding guide and short module summaries.==
5. The graph and guide are saved in the database so they don't need to be rebuilt every time.

**Why it's useful:** If you change file X, the map tells you what else might break.

We only borrow the **idea** of Understand-Anything (map + guide). We do **not** install or run its plugin or code; we write our own small version.

## Feature 2: The museum (ColdCase — my existing project)

**What the user sees:** A list of **hotspots**, meaning files that get changed a lot or matter a lot. Opening one shows a **case file**: a short story such as "This retry loop was added after an outage, because of this commit and this issue," with links to the exact evidence. Those links are the **receipts**.

**How it works behind the scenes:**

1. The app reads the repository's **history**: commits, `git blame` (who changed which line), and linked pull requests and issues.
2. It finds the hotspots by counting which files change most.
3. For each hotspot, it gathers the related commits, PRs and issues.
4. ==🔴An AI model drafts **claims** like "this check was added to fix bug #42."==
5. Then comes the important part: **deterministic checks**, meaning ordinary code that does not use AI. It verifies each claim against the real evidence, so the AI cannot invent a story. Claims that fail are dropped. Guesses (inferred claims) are labeled and never shown as trusted fact.
6. Verified case files are saved to the database.

This is the trick that makes the feature trustworthy: **AI proposes, normal code verifies.**

## The combined feature: File view

This is the feature from your notes, and it's where the two halves meet. When you click a file, one page shows:

- **Left side (map):** which module it belongs to, what it depends on, and what depends on it.
- **Right side (museum):** its history, past bugs and design decisions. Files that are not hotspots honestly say "not analyzed for history".

Nothing new is computed. The app just takes the two saved results for that file and puts them side by side, so it's fast and costs no AI calls. That one screen is your project's main selling point.

## How the app is built: 3 tiers

Your mentor's 3-tier requirement is easy to explain with a restaurant:

|Tier|Restaurant|In Trace Harbor|
|---|---|---|
|**Frontend**|The dining room, what the customer sees|A React (Vite) website with the graph, guides and file view|
|**Backend**|The kitchen, where the work happens|A Node.js Express API plus a background job runner running the two modules and calling the AI|
|**Database**|The pantry, where everything is stored|PostgreSQL holding users, sessions, maps and case files|

## The full journey, step by step

1. You log in with GitHub (OAuth — required by the college). Then you paste a public repo link or pick one of your public repos.
2. The **frontend** sends the request to the **backend**.
3. The backend doesn't do the heavy work right away. It creates a **job** row and answers immediately: "Got it, working on it." Analysis can take minutes, and the website shouldn't freeze. The browser checks the job status every few seconds until it finishes.
4. The **job runner** (same backend process, one job at a time) picks up the job, clones the repo into a temporary folder, runs the map module and the museum module on the same copy, and deletes the folder afterwards.
5. When the AI is needed, both modules ask the **Model Adapter** — one small piece of code that talks to whichever AI is configured by environment variables (a free OpenAI-compatible endpoint like Groq or Gemini, or local Ollama), so the modules never talk to AI providers directly. If there is no key or the call fails, the app says so clearly and still shows the map and raw history. No fake answers.
6. Results go into the **database** (PostgreSQL).
7. The frontend shows a "done" status, and you browse the map, the case files and the file view.

## Cost and demo day

Everything is $0: free model tiers or local Ollama, local Docker for the demo, optional free hosting, and saved demo results so the viva doesn't depend on free quotas or a sleeping server.
