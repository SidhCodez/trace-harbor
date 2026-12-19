Here is the whole app explained from zero, as if you were showing it to a friend who has never seen it.

Imagine you join a company and get handed a huge code-base with 2,000 files. You have two questions:

1. **"How is this thing organized?"** Which parts exist, and what depends on what?
2. **"Why is this code written like this?"** Why is there a strange workaround here? What broke in the past?

Trace Harbor answers both. Think of it as a **city map plus a city museum** for a code-base. The map shows the layout. The museum tells the stories behind the buildings.

## Feature 1: The map (Understand-Anything)

**What the user sees:** They add a repository and get an architecture view: a diagram of the main parts (for example "login", "payments", "database layer"), arrows showing which parts use which, and a written "start here" guide for newcomers.

**How it works behind the scenes:**

1. The app downloads (clones) the repository.
2. It reads the files and finds the structure: folders, modules, which file imports which, and where the program starts.
3. It builds a **dependency graph**, which is a list of "A depends on B" connections.
4. ==🔴An AI model reads this structure and writes the plain-English onboarding guide.==
5. The graph and guide are saved in the database so they don't need to be rebuilt every time.

**Why it's useful:** If you change file X, the map tells you what else might break.

## Feature 2: The museum (ColdCase)

**What the user sees:** A list of **hotspots**, meaning files that get changed a lot or matter a lot. Opening one shows a **case file**: a short story such as "This retry loop was added after an outage, because of this commit and this issue," with links to the exact evidence. Those links are the **receipts**.

**How it works behind the scenes:**

1. The app reads the repository's **history**: commits, `git blame` (who changed which line), and linked pull requests and issues.
2. It finds the hotspots by counting which files change most.
3. For each hotspot, it gathers the related commits, PRs and issues.
4. ==🔴An AI model drafts **claims** like "this check was added to fix bug #42."==
5. Then comes the important part: **deterministic checks**, meaning ordinary code that does not use AI. It verifies each claim against the real evidence, so the AI cannot invent a story. Claims that fail are dropped.
6. Verified case files are saved to the database.

This is the trick that makes the feature trustworthy: **AI proposes, normal code verifies.**

## The combined feature: File view

This is the feature from your notes, and it's where the two halves meet. When you click a file, one page shows:

- **Left side (map):** which module it belongs to, what it depends on, and what depends on it.
- **Right side (museum):** its history, past bugs and design decisions.

Nothing new is computed. The app just takes the two saved results for that file and puts them side by side, so it's fast and costs no AI calls. That one screen is your project's main selling point.

## How the app is built: 3 tiers

Your mentor's 3-tier requirement is easy to explain with a restaurant:

|Tier|Restaurant|In Trace Harbor|
|---|---|---|
|**Frontend**|The dining room, what the customer sees|A Next.js/React website with the graph, guides and file view|
|**Backend**|The kitchen, where the work happens|A Node.js API plus background workers running the two modules and calling the AI|
|**Database**|The pantry, where everything is stored|PostgreSQL holding users, repos, graphs and case files|

## The full journey, step by step

1. You log in with GitHub (OAuth) or paste a repo link.
2. The **frontend** sends the request to the **backend**.
3. The backend doesn't do the heavy work right away. It puts a **job** in a queue and answers immediately: "Got it, working on it." Analysis can take minutes, and the website shouldn't freeze.
4. A **background worker** picks up the job, clones the repo into a temporary workspace, runs the map module and the museum module, and deletes the workspace afterwards.
5. When the AI is needed, the worker asks the **Shared Model Service**. That is one small piece of code with one job: talk to whichever AI is configured (a free API like Gemini or Groq, or local Ollama), so the modules never talk to AI providers directly. If you change providers later, you change one place.
6. Results go into the **database**.
7. The frontend shows a "done" status, and you browse the map, the case files and the file view.

## Why it's designed this way

- **Queue and workers:** long jobs never block the website.
- **Shared Model Service:** free AI tiers have rate limits, so one gateway can retry, wait and count tokens in one place.
- **Saved results:** you analyze once and browse many times, which saves your free quota.
- **Verification step:** it makes your project more credible than "an AI said so."

## How _you_ will build it (the process)

You'll write documents first (product brief, architecture, data model, task specs), then let Codex build from those specs in small tasks. The order is: project skeleton, database, API and login, queue and workers, model service, the two modules, then the dashboard. The first target is one complete slice: paste a repo, get a map and case files, and see them in the file view.

One honest note: I've described the two modules from what your README says. When you read the two upstream repos in Phase 1, check how each one really takes input and produces output, because that decides how your workers call them and how the file view joins their data.

Would you like me to turn this into a one-page "How Trace Harbor works" section for your documentation, or start the Phase 0 product brief?