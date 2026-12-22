# Agent LLMs

![TypeScript](https://img.shields.io/badge/TypeScript-6.0-blue.svg)
![Obsidian](https://img.shields.io/badge/Obsidian-1.13.2%2B-7C3AED.svg)
![Platforms](https://img.shields.io/badge/Platforms-Desktop%20%7C%20Mobile-blue.svg)
![AWS Bedrock](https://img.shields.io/badge/AWS-Bedrock-FF9900.svg)
![Google Gemini](https://img.shields.io/badge/Google-Gemini-4285F4.svg)
![OpenAI](https://img.shields.io/badge/OpenAI-GPT-412991.svg)
![Ollama](https://img.shields.io/badge/Ollama-Local-000000.svg)
![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-CI%20%2B%20Release-2088FF.svg)
![License](https://img.shields.io/badge/License-MIT-green.svg)

[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20A%20Coffee-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/teinam)

[English](README.md) | [한국어](README-KR.md) | [日本語](README-JA.md)

This documentation describes **1.0.6**. See the [changelog](CHANGELOG.md) for version history.

An AI assistant sidebar plugin for Obsidian with multi-provider backend support — AWS Bedrock, Google Gemini, OpenAI, and Ollama.

> **Note on command names:** command palette entries, notices, the status bar, and tool results follow the UI language you pick in settings (English, 한국어, 日本語). Obsidian caches the palette at load time, so restart the app after switching languages to see the new names.

## Features

- **Multi-Provider AI Backend** — Switch between AWS Bedrock (Claude), Google Gemini, OpenAI, and Ollama from settings
- **Streaming Chat** — Real-time streaming responses in the sidebar
- **Graph RAG Vault Search** — Chunk-level embeddings combined with link traversal (outlinks and backlinks) and a minimum relevance threshold
- **Vault Search in Chat (RAG)** — General questions are answered directly, and the vault is searched only when you ask about your own records. Search results show up to 2,000 characters of the match with its heading, or the whole section when it fits. Notes are read only when the results are not enough: one section when a heading is given, or every note in full when you ask for a summary of a folder or a period, up to 50 notes in one `read_notes` call. PDFs in the vault are read as text. How much one read returns follows the selected model's context window. When tool calls reach the 10-round limit, keep failing, or no longer fit in the context, chat makes one more call to answer from what it found
- **Second Brain Layer** — Opt-in knowledge layer (off by default) that can write wiki notes into a dedicated folder, with sentinel blocks that preserve your own notes
- **Knowledge Gap Report** — Finds structural gaps in the vault from index data alone (0 LLM calls)
- **Hybrid Search** — Lexical matches are fused with vector search by reciprocal rank fusion, so exact strings (error codes, function names, versions) are not lost to embedding similarity
- **Filtered Search** — The AI can narrow vault search by folder, tags, and modification date range
- **Frontmatter Property Search** — Filter by any frontmatter property with `=`, `!=`, `>`, `>=`, `<`, `<=`, and `~` (substring). `>`, `>=`, `<`, and `<=` compare numbers or YYYY-MM-DD dates, so `date >= 2026-12-01` works. Dot notation reaches nested keys, so `project.status = active` works. Invalid filters are reported rather than silently dropped, so a bad condition never masquerades as a whole-vault search
- **AI Change Ledger & Safe Undo** — Every note-changing AI action is recorded with a before/after snapshot (last 20). Undo restores the snapshot **only if you have not edited its files since**. If you have, nothing is overwritten, and you can skip that record to undo the one before it. Moves are undone by renaming back, so links stay intact
- **Attachment RAG** — `.txt`, `.csv`, `.json`, and `.html` files in your vault are indexed and searchable alongside notes, not just read once and discarded
- **Source Provenance** — Synthesis notes record a content hash per source chunk. When a source changes, the note is marked outdated, and regenerating shows a diff of what changed
- **Bases Dashboard** — Generates a `.base` file with four views (decision ledger, open questions, outdated knowledge, review queue) from your vault data. Files you wrote yourself are never overwritten
- **Citation Verification** — Cited note paths and `#heading` anchors are checked against the index; unresolved citations are flagged under the answer
- **Contradiction Review** — Approve contradiction fixes note by note; only the generated region is replaced (0 LLM calls to apply)
- **Link Suggestions** — Proposes links for orphan and stub notes from index embeddings (0 LLM calls)
- **Wiki-wide link suggestions** — Does the same for every note in the wiki folder, so wiki notes connect to each other and to your own notes in the graph. Links are written only into wiki notes, and only the ones you approve
- **Duplicate Candidates** — Finds notes covering the same subject and proposes a canonical note plus aliases; nothing is deleted or merged (0 LLM calls)
- **Decision Ledger** — Collects scattered decisions with rationale, owner, deadline, and sources; superseded decisions are marked rather than deleted
- **Inbox Triage** — Suggests titles, folders, and tags for newly captured notes; renames go through Obsidian's link-preserving API
- **Review Queue** — Resurfaces 5 notes you have not opened in a while but that are well linked (0 LLM calls)
- **Conversation Harvest** — Extracts conclusions, decisions, rationale, and open questions from a saved chat session into a searchable note
- **Reasoning Effort** — Set reasoning depth per model; omitted on models that do not support it
- **Auto Tag Generation** — Analyze note content and suggest relevant tags
- **Templates** — Custom templates with variable substitution
- **P.A.R.A Organizer** — Finds your Projects, Areas, Resources and Archives folders (creating missing ones) and suggests where folders and notes belong; only the moves you approve are applied, and they can be undone
- **Web Clipper** — Fetch, translate, and summarize web pages as markdown notes
- **MCP Server Integration (Desktop Only)** — Model Context Protocol servers (uvx, Docker)
- **File Management** — Create, edit, move, and delete notes through AI
- **Multilingual UI** — English, 한국어, 日本語. Settings, sidebar, command palette, notices, status bar, tool results, and error messages all follow your choice
- **File Attachments** — Drag-and-drop, clipboard, file search. Text files such as `.md` and `.txt` work on all four backends. How much is sent follows the selected model's context window: each file up to a quarter of the conversation budget and all files together up to half (about 200,000 and 400,000 characters on a 1M-token model, and about 23,000 and 46,000 on a 128K-token model). A cut is marked in the prompt and on the file chip. Images work on all four backends; PDFs on Bedrock and Gemini; Office documents on Bedrock. Unsupported combinations are refused with the list of backends that can handle the format, rather than dropped silently
- **Chat Session History** — Save and restore past conversations
- **Obsidian Skills** — Six built-in knowledge modules: `obsidian-markdown`, `obsidian-bases`, `json-canvas`, `korean-writing`, `business-english-writing`, `second-brain`
- **Chat Export** — Export conversations as markdown files
- **Response Regeneration** — Regenerate the last AI response
- **Conversation Search** — Search through saved chat sessions
- **MCP JSON Editor** — Real-time validation, auto-formatting, bracket matching, and templates
- **Note Change and MCP Tool Confirmation** — Approval before file-changing tools and every MCP tool call (on by default)
- **Answers Load Nothing From the Web** — Images and embeds in an answer show as links, HTML that loads resources shows as text, and code blocks that other plugins run (such as `dataviewjs`) show as plain code. A hidden instruction cannot send note content out through an image address
- **Context Window Management** — Older messages are trimmed to fit the selected model's context window (1M tokens for the Claude 5 family, 1.05M for GPT-6), keeping room for the model's full output and for one `read_notes` call of tool results. Tokens are estimated from characters: one token per Korean, Chinese, or Japanese character, and one per 2.5 characters of English and other ASCII text. There is no max tokens setting: answers can run to the model's output limit. A custom OpenAI-compatible server (Base URL) applies its own default output length, which on some servers is only a few thousand tokens. On Ollama, before each answer the plugin reads the context length the server loaded the model with from `/api/ps` (loading the model first if it is not running), fits the conversation to it, and leaves a quarter of it, up to 32,000 tokens, for the answer. If it cannot read the length, it assumes 128K tokens. Ollama's default context depends on GPU memory and is 4K below 24 GB, too small for even the app's instructions and tool descriptions; in that case the answer starts with a notice to raise the context length to 64K or more in Ollama's settings (or with `OLLAMA_CONTEXT_LENGTH`) and restart Ollama. That notice takes the place of the notice that tool results grew too large, and it stays when the chat is reopened or exported

## Installation

Supports desktop, phones, and tablets with Obsidian **1.13.2 or later**.

Obsidian 1.13+ settings search can find the settings shown for the current backend. Earlier Obsidian versions retain the settings screen.

### BRAT (Recommended)

1. Install the [BRAT](https://github.com/TfTHacker/obsidian42-brat) plugin
2. Add this repository URL in BRAT settings: `https://github.com/teinam/obsidian-agent-llms`
3. Enable the plugin

### Manual

1. Download `main.js`, `styles.css`, `manifest.json` from the latest [Release](../../releases)
2. Copy to `.obsidian/plugins/agent-llms/`
3. Enable in Settings → Community Plugins

### Upgrading from an earlier version

Version 0.4.0 changes the plugin ID from `ai-assistant` to `agent-llms`. The old ID was already claimed by an unrelated plugin in Obsidian's community plugin registry (`qgrail/obsidian-ai-assistant`), so Obsidian's updater treated this plugin's folder as that one and overwrote it. Nobody else has registered the new ID.

- **Disable the old plugin before enabling the new one.** If both are enabled simultaneously, the old plugin's index save can interleave with the new plugin's migration read, resulting in a torn copy (this self-heals through re-indexing but takes time).
- **The plugin folder changes, so reinstallation is required.** If you use BRAT, remove the old entry and add it again. Leave the old folder in place until the migration notice appears — that is where your settings are copied from.
- **Settings (`data.json`)**, vault index, chat history, sessions, MCP config, and credentials **are automatically copied on first launch**. Your backend choice, models, region, Second Brain settings, and custom skills are all preserved. The old files remain in place, so rolling back to a previous version works seamlessly.
- **You must reopen the sidebar once.** Obsidian records view identifiers in the workspace layout, and the plugin cannot rewrite that for you.
- A notice appears once the migration completes. **Then delete `.obsidian/plugins/ai-assistant/`** — if the overwriting update already ran, that folder holds an unrelated plugin's code rather than this one. The old data files (`.ai-assistant-*.json`, `.bedrock-assistant-*.json`) are no longer used either; you may delete them manually if vault size is a concern. The index file can be tens of MB due to embeddings.

If you were using the `kiro-edition` (Assistant Kiro), the same migration applies. That edition was merged into main in 0.3.0, and `.assistant-kiro-*.json` data is also migrated automatically.

## Quick Start

### 1. Choose AI Backend

Settings → Agent LLMs → **AI Backend**:

- **Bedrock** — AWS Bedrock (Claude and other Bedrock-hosted models)
- **Gemini** — Google Gemini. Requires an API key from [Google AI Studio](https://aistudio.google.com/).
- **OpenAI** — OpenAI or any OpenAI-compatible endpoint
- **Ollama** — A local Ollama server

The sidebar icon, model list, and branding update dynamically when you switch.

> **Backend support policy:** This plugin relies on embedding APIs for Graph RAG vault search, so only providers with embedding endpoints are supported. The Anthropic direct API is excluded because it offers no embedding endpoint — use the Bedrock backend to access Claude models.

### 2. Configure Credentials

**Bedrock:** Set the AWS Region and configure authentication. On PC, choose a tab under **Authentication**: **SSO / Roles Anywhere (PC)** (enter `~/.aws/config` profile names; Roles Anywhere is tried first, then SSO) or **API key** (AWS Console → Bedrock → API keys). The plugin uses only the selected method and does not switch to the other one when it fails. Mobile uses only the **Bedrock API key**. The plugin does not refresh the API key automatically; replace the secret's value when it expires.

Key issuance, model access, and using multiple machines: [Bedrock setup guide](docs/bedrock-setup-en.md)

> Only the profiles and key entered in settings are used. The plugin never falls back to the AWS SDK default credential chain (`[default]` profile, environment variables).

Required IAM permissions:

- `bedrock:InvokeModelWithResponseStream`
- `bedrock:InvokeModel`
- `bedrock:ListFoundationModels`
- `bedrock:ListInferenceProfiles`
- `bedrock:CallWithBearerToken` (API key only)

**Gemini:** Select or create a secret that holds your API key from [Google AI Studio](https://aistudio.google.com/).

**OpenAI:** Select or create a secret that holds your API key. To use an OpenAI-compatible endpoint, set the base URL including `/v1`; leave it empty for the official API. With the official API the model list shows the GPT-5.4/5.5 family; with a compatible endpoint it shows every model the server lists. If your model is not listed, type its ID in the field next to the list.

**Ollama:** Enter the server base URL, or leave it empty to use `http://localhost:11434`. No API key is needed.

> **Key storage:** API keys are kept in Obsidian's keychain (Settings → Keychain), on desktop and mobile alike. Each key field lets you pick or create a secret, and the vault's `data.json` stores only the secret's name. Secrets are stored per vault and per device, so create a secret with the same name on each device and vault you use.

Keys saved by earlier versions are moved into the keychain the first time a vault loads: the desktop credential file (`agent-llms-credentials.json` under Electron's `userData`), the single mobile SecretStorage entry, and any key left in `data.json`. The desktop file is shared by every vault on that computer, so it is left in place; a vault that has moved its keys does not read it again. If the OS keychain is locked, the move is retried on the next start. Mobile preserves unreadable desktop ciphertext in `data.json` for desktop migration and never uses it as an API key.

### 3. Open the Sidebar

Use the ribbon icon or run **Open assistant** from the command palette. Chat opens in the right sidebar on both desktop and mobile.

### 4. Index Your Vault (Optional)

Click 🔍 in the chat header to index notes for semantic search, or run **Index vault**. Indexing is required for Graph RAG search and for the Second Brain tools that search the vault. `emerge` needs the index too, because it enumerates index entries. `architect` and `update_index` read the vault file list directly and work without an index.

## Usage

### Chat

On desktop, press Enter to send. On mobile, Enter inserts a newline; use the send button or Ctrl/Cmd+Enter to send. The AI responds in real-time streaming. Attach notes for context using the toolbar buttons:

- 📎 Attach current note
- 🔍 Search and attach any file
- 📁 Attach text files (`.md`, `.txt`, …), images, and PDFs from your computer via file picker, drag-and-drop onto the input area, or clipboard paste

The web search toggle (globe icon) in the input toolbar only turns on if a search MCP (`fetch`, `exa`, or `brave`) is configured, or if you are on the Gemini backend, which has native Google Search grounding. Otherwise clicking it shows a notice and the toggle stays off.

Mobile does not run local MCP servers, so this toggle is available only for Gemini's native web search.

### Reasoning Effort

Settings → Agent LLMs → **Generation Settings** → **Reasoning Effort** sets how much reasoning the model does.

The current value is shown next to the model name at the bottom of the chat (for example, `Opus 5.5 · high`). Type `/effort high` in chat to change it, or `/effort` alone to see the current value and the levels the model accepts. The command is not sent to the model or saved in the conversation, and the change applies from the next request.

Allowed values depend on the selected provider and model (for example, Anthropic models on Bedrock accept `xhigh` and `max`; Gemini Pro models accept only `low` and `high`). The setting is only shown for models that support reasoning effort, and requests to models that do not support it fall back to the provider's default sampling behavior. If you switch to a model that does not allow your saved value, it is clamped to the nearest allowed level.

### Graph RAG Vault Search

Notes are split into chunks and embedded, then a search walks outlinks and backlinks
from the best matches to pull in related neighbours. Start indexing from the search icon
in the sidebar header, or the `Index vault` command. Edited files are re-indexed automatically.

Details: [Graph RAG & Second Brain](docs/second-brain-en.md)

### How Chat Uses Your Vault

Chat decides from the question whether to search your vault. These are instructions to the model, so it can occasionally choose differently.

- **General questions** — Explaining a concept, writing code, and everyday questions are answered directly from the model's own knowledge, without searching the vault. If your notes might add something, the reply ends with a one-line offer to look in the vault.
- **Questions about your own records** — When you ask about your records, past events, decisions, people, or projects, or mention your notes or vault, chat searches the vault with `search_vault`. If you want it to search, say "in my notes" or "in my vault".
- **Questions about a period** — For a period such as "last week" or "this month", chat computes the dates from today and finds notes by the date they record: a date in the file name (with `list_files`) or a frontmatter date (such as `date >= 2026-12-01`). It filters by modification time only when you ask what changed in that period or the notes carry no date, because editing a note later changes its modification time.
- **Summaries of a set of notes** — To summarize, compare, or review a folder, a project, or a period, chat first finds every note in the set, then reads them in full with `read_notes`, up to 50 notes in one call. It says which notes it could not read.

Each search result shows up to 2,000 characters of the matched text, together with the heading it falls under. With more than 10 results, each result is shortened so that one search does not grow too large (to no less than 500 characters). When the section that contains the match fits within that length, the whole section is shown. Only headings that Obsidian recognizes are shown, so `#` comments inside code blocks never appear as headings.

For other questions, chat reads a note with `read_note` only when the search results are not enough, and passes the heading shown with the result to read just that section. If several headings share that name, all of those sections are read; if the heading does not exist, the note's heading list is returned. Without a heading, the whole note is read.

How much one read returns follows the selected model's context window. A note is read up to a quarter of the conversation budget, and one `read_notes` call up to half: about 200,000 and 400,000 characters on a 1M-token model, and about 23,000 and 46,000 on a 128K-token model. The limits count one token per character, as Korean, Chinese, and Japanese text uses, so English notes take well under the budget. To keep room for these results, older messages of a long conversation are trimmed so that the conversation fills at most about half of the budget. A longer note is cut, and the result gives the character position to continue from: passing it to `read_note` as `offset` reads the rest (with the same heading, for a section), or the note can be read by its headings. When a `read_notes` call grows past its limit, the remaining notes are not read. Notes that could not be read and notes left for the next call are listed at the start of the result, where a cut reaches them last.

PDFs in the vault are read as text with the PDF.js library built into Obsidian, so this works on all four backends. Each page starts with a `[p. N]` mark, and `read_note` takes `pages` (such as `"5"` or `"3-10"`) to read only those pages. When a long PDF is cut, the result names the pages to read next and, if the cut falls inside a page, the `offset` to continue that page from. Korean, Chinese, and Japanese PDFs are read with the character maps (CMaps) that come with Obsidian. Pages without text, such as scanned pages, get no `[p. N]` mark and do not use up the limit. A PDF without any text, such as a scan, is reported as unreadable, and so are images, recordings, videos, archives, and other binary files. Stopping an answer while `read_notes` or a PDF is being read stops the reading before the next note or page.

When an answer uses the vault, it cites the note paths it used. When it mixes your notes and general knowledge, it says which part came from where. If the vault has nothing relevant, it says so before answering from general knowledge.

One answer can take up to 10 rounds of calling tools and reading their results. Several tool calls requested in one response run in the same round. At the limit, chat runs no more tools and answers once more from what it has gathered, with "Reached the tool round limit (10), so this answer is based only on what was found so far." below the answer. If it still cannot finish, a notice asks you to send another message to continue. For broad research, attach the relevant notes or narrow the question.

When the tool results of one answer no longer fit in the model's context, the result that does not fit is cut, the calls after it are not run, and chat answers once more from what it has read, with "The tool results grew too large for one answer, so this answer uses only what was read so far." below the answer. If that answer cannot be written either, a notice asks you to ask again about a narrower range.

When three tool calls fail in a row, or one tool fails three times without succeeding in between, chat still finishes the calls already requested in that response, then runs no more tools and answers from what it found, with "Tool calls kept failing, so no more tools were run and this answer is based only on what was found so far." below the answer. If that answer cannot be written either, an error notice says the tool loop was stopped.

If a request fails after text or tool results have come in, for example with a server error in the middle of an answer, the error is shown, and the text and tool calls received so far stay in the conversation. If the last answer after a limit fails, its error is shown together with the limit notice. If an answer reaches the model's output limit, or Bedrock stops it at the context limit, a notice below it says the answer was cut off; send another message to continue. Starting a new chat or opening a past chat while an answer is being written stops that answer, and it is not added to the other chat. Reopening a past chat shows the limit, cut-off, and error notices of its answers again (for answers saved from 1.0.5 on). Exporting a chat to the vault writes the same notices under each answer.

The conversation keeps a record of up to 50 tool calls from each answer, with the input and an excerpt of each result, so a follow-up question can see which notes were requested and what came back. Results after the tenth call are kept shorter; a follow-up that needs the full text has to read the notes again. A result that was cut to fit the answer's context is recorded as cut short, and a call that was not run is recorded as not run, so a follow-up does not take either for a complete result.

### Second Brain Layer

A layer that creates and maintains wiki notes grounded in your existing notes.
It is **off by default** — enable it explicitly under Settings → Second Brain.

- Read-only tools (challenge, connect, emerge, reconcile) never create notes; they only return analysis.
- Generation tools (synthesize, architect, and others) write only inside the wiki folder you configure.
- Generated regions are wrapped in `<!-- @generated:KEY -->` markers, so regenerating **keeps any notes you wrote yourself in the same file**.
- Commands that run a Second Brain tool (synthesize, challenge, connect, emerge, architect, and others) show a notice while they run, and the same command does not start again until it finishes. While Second Brain is off, its tools are not sent to the chat model.

**Quick start:** Index the vault → turn on Second Brain → create wiki notes with "Synthesize topic" or a chat request → connect them with "Suggest links across the wiki" → let the scheduler refresh the index and Knowledge Gaps. Step by step: [Quick start](docs/second-brain-en.md#quick-start). The same steps are at the top of Settings → Second Brain.

Details: [Graph RAG & Second Brain](docs/second-brain-en.md)

### Web Clipper

Click the globe icon (🌐) in the action toolbar above the chat input → enter a URL. The page is fetched, translated (if needed), and summarized as a markdown note.

The generated frontmatter has four fields: `source` (the URL), `created` (the date), `type: web-clip`, and `tags: [web-clip]`.

### P.A.R.A Organizer

1. Open Settings → Agent LLMs, scroll to the **Vault** section, and click **Organize with P.A.R.A**. The dialog explains what is sent to the AI and changes nothing until you click **Start**
2. The plugin finds your Projects, Areas, Resources and Archives folders by name, so `Projects`, `1 - Projects` and `03 자료` all work. If a root is missing, applying creates it as `01. Projects`, `02. Areas`, `03. Resources` or `04. Archives`. If two top-level folders match the same category, the run does not start and the dialog lists them. Merge them, then run again
3. Each run suggests three kinds of moves:
   - top-level folders outside P.A.R.A
   - notes that look misplaced, because most of their closest notes in the index sit in one other subfolder (this needs the index; notes without an index vector are skipped)
   - notes that have no place yet: notes at the vault root, in your new-note folder, or directly inside the Projects, Areas or Resources root
4. While it runs, the dialog shows progress and a **Stop** button. Stopping discards the suggestions
5. The review screen lists **Folders** and **Notes** separately. Each suggestion shows where it goes and the AI's reason. Every box starts unchecked, so check what you want, or click **Select all**. A summary above the list shows what was skipped, such as notes without an index vector, names already taken, and AI failures. Links are updated according to your Obsidian settings
6. To revert, run the **Undo last AI change** command. It also reverts a whole folder move

Nothing is ever moved into Archives. You choose what to archive yourself.

**Protected from moves:** this plugin's own folders; the folders and files set in Obsidian's templates, daily notes, unique notes and attachment settings; the folders and files named in the settings of every installed plugin; and top-level folders named after a plugin. The review screen lists them. Detection can miss some plugins, so the review screen shows a warning whenever folder suggestions appear: do not check a folder that a plugin uses.

**What is sent to your configured AI model:** the note path, title and first 1,500 characters; candidate folder paths with the titles of their closest notes (up to 5); and, for a folder, its name and the 10 most recently edited note titles. A run makes at most 200 AI calls, and items beyond that are skipped and counted in the summary.

### MCP Server (Desktop Only)

Settings → MCP Servers → Edit Config:

```json
{
  "mcpServers": {
    "fetch": {
      "command": "docker",
      "args": ["run", "-i", "--rm", "mcp/fetch"]
    }
  }
}
```

Both `uvx` (Python) and `docker` are supported. A tool result longer than 100,000 characters is cut, and the cut is marked in the result.

Declare API keys, proxies, `DOCKER_HOST`, and other server-specific values in that server's `env`; the full parent environment is no longer inherited. These values are stored in the vault's `.obsidian/plugins/agent-llms/mcp.json`, so manage that file's sync scope when it contains secrets. This is separate from local encrypted storage of AI backend keys.

**Confirm note changes and MCP tools** shows the tool name and input before every MCP call (on by default). Text the assistant reads, such as a clipped web page, can hide instructions, so keep it on unless you trust every source. Checking **Execute without asking from now on** turns it off only when you approve, not when you deny. **Stop all** also cancels servers that are still initializing.

## Network Usage

This plugin makes network requests to the following external services:

- **AWS Bedrock API** — When using the Bedrock backend, requests are sent to AWS Bedrock endpoints for chat, embedding, and model listing. The specific region endpoint depends on your configured AWS Region (e.g., `bedrock-runtime.us-east-1.amazonaws.com`).
- **Google Gemini API** — When using the Gemini backend, requests are sent to `generativelanguage.googleapis.com` for chat, embedding, and model listing.
- **OpenAI API** — When using the OpenAI backend, requests are sent to `https://api.openai.com/v1` for chat, embedding, and model listing, or to the OpenAI-compatible base URL you configure.
- **Ollama** — When using the Ollama backend, requests are sent to your Ollama server (default `http://localhost:11434`), which is local unless you point it elsewhere.
- **Web Clipper** — When using the Web Clipper feature, the plugin fetches the target URL to retrieve page content for summarization.
- **MCP Servers (Desktop Only)** — When MCP servers are configured, the plugin communicates with locally spawned MCP server processes via stdio.
- **Sponsor banner** — Opening the settings screen, or the notice shown once after an update, loads the sponsor button image from `cdn.buymeacoffee.com`.

No data is sent to any third-party analytics or tracking services.

## System Access

Process execution, filesystem access outside the vault, and MCP environment variables apply only on desktop. API keys are kept in Obsidian's keychain on every platform; vault and clipboard access are shared. MCP servers have their own access privileges.

- **Process execution** (`child_process.spawn`) — Saved MCP commands run on startup or reconnection with `shell: false`. The plugin does not insert a shell, but it does not sandbox the command or scripts supplied as arguments. No server configuration means no server process. A direct child that remains alive three seconds after stopping receives a force-kill signal.
- **Filesystem access outside the vault** (Node `fs`) — Earlier versions kept AI backend keys encrypted in `agent-llms-credentials.json` under Electron's `userData` directory. The plugin reads that file once per vault to move the keys into Obsidian's keychain, and does not modify or delete it. Credential files of legacy plugin IDs are copied within the same directory first. MCP executable lookup uses Node's `spawn` and `PATH`.
- **Environment variables** — Only `PATH`, `HOME`, `USERPROFILE`, `APPDATA`, `LOCALAPPDATA`, `SYSTEMROOT`, `SYSTEMDRIVE`, `COMSPEC`, `PATHEXT`, `TMPDIR`, `TMP`, `TEMP`, `LANG`, `LC_ALL`, and `LC_CTYPE` are inherited by default. Per-server `env` overrides are then applied. Other tokens and runtime options are not passed automatically. A server controls how it uses or transmits values explicitly provided to it.
- **Vault enumeration** — Search, Graph RAG indexing, Second Brain, and file selection use Obsidian's file-list APIs. Indexing splits notes and supported text attachments into chunks and **sends them to the configured embedding API**. Attached files and notes, and tool-read content, can also enter model requests. Remote endpoints receive this content; local Ollama keeps these requests on the device.
- **Clipboard** — Written when you press a message's copy button and read when you paste into chat. Success appears only after the write completes; failures show a notice.

See the [mobile support guide (Korean)](docs/mobile-support.md) for mobile behavior and validation, and the [changelog](CHANGELOG.md) for earlier changes.

### Verifying a release

Release assets from `0.7.6` onward carry GitHub artifact attestations, so you can confirm they were built from this repository:

```bash
gh attestation verify main.js --repo TeiNam/obsidian-agent-llms
```

## Desktop and Mobile

Chat, vault search, note editing, Graph RAG, and Second Brain share the same code on desktop and mobile. Local MCP server execution and MCP settings are desktop-only.

For Ollama on mobile, configure a server address reachable from that device; `localhost` refers to the phone or tablet itself. Keep the app in the foreground for long indexing or agent tasks. See the [device setup and testing guide (Korean)](docs/mobile-support.md).

## License

[MIT](LICENSE)
