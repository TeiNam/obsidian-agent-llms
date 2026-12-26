<div align="center">

# Agent LLMs

**An AI assistant for Obsidian that answers from your notes and asks before it changes them**

[![CI](https://github.com/TeiNam/obsidian-agent-llms/actions/workflows/ci.yml/badge.svg)](https://github.com/TeiNam/obsidian-agent-llms/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/TeiNam/obsidian-agent-llms)](https://github.com/TeiNam/obsidian-agent-llms/releases)
[![Obsidian](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2FTeiNam%2Fobsidian-agent-llms%2Fmain%2Fmanifest.json&query=%24.minAppVersion&prefix=v&suffix=%2B&label=Obsidian&logo=obsidian&logoColor=white&color=7C3AED)](https://community.obsidian.md/plugins/agent-llms)
[![License](https://img.shields.io/github/license/TeiNam/obsidian-agent-llms)](LICENSE)

![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?logo=typescript&logoColor=white)
![Amazon Bedrock](https://img.shields.io/badge/Amazon_Bedrock-FF9900)
![Google Gemini](https://img.shields.io/badge/Google_Gemini-8E75B2?logo=googlegemini&logoColor=white)
![OpenAI](https://img.shields.io/badge/OpenAI-412991)
![Ollama](https://img.shields.io/badge/Ollama-000000?logo=ollama&logoColor=white)

[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20A%20Coffee-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/teinam)

[Quick Start](#quick-start) · [Guide](docs/guide-en.md) · [Privacy](#privacy-and-network-use) · [Plugin page](https://community.obsidian.md/plugins/agent-llms) · [Changelog (Korean)](CHANGELOG.md)

**English** · [한국어](README.ko.md) · [日本語](README.ja.md)

<img src="docs/assets/demo.gif" alt="In the sidebar, the assistant is asked what was decided about backups and answers from the vault with links to the notes. Asked to add a task, it shows the change first, and the task appears in the open note only after Execute is clicked" width="800">

</div>

Agent LLMs adds a chat sidebar to Obsidian that searches your vault, cites the notes it used, and edits notes when you ask.
It is for people whose answers are already somewhere in their vault, and who want to choose where those notes are sent: Amazon Bedrock, Google Gemini, OpenAI, or an Ollama server on their own computer.

## What you get

- **Answers you can check.** Search combines meaning, exact words, and the links between notes. Answers cite note paths, and a citation that matches no note is flagged.
- **No surprise edits from chat.** By default, chat shows the change and waits for your approval before it touches a note. The last 20 AI changes can be undone, as long as you have not edited those files since.
- **Your choice of model.** Switch between four backends in settings. With Ollama on your own computer, chat and indexing requests stay there.
- **Notes that turn into a wiki.** The optional Second Brain layer writes topic summaries, decision lists, and gap reports into one folder, and keeps the text you add to them.
- **A tidier vault.** The P.A.R.A organizer suggests where folders and notes belong. Only the moves you check are made.
- **PDFs, images, and web pages too.** Chat reads PDFs in your vault, accepts attached files, and saves web pages as summarized notes.
- **Desktop and mobile.** Chat, search, and editing work on both. Local MCP servers are desktop only.

## Quick Start

You need Obsidian **1.13.2 or later** and one AI backend. The plugin is free; the backend may charge you for usage.

| Backend | What you need | Who bills you |
|---|---|---|
| Amazon Bedrock | AWS account, plus a Bedrock API key or an AWS profile ([setup guide](docs/bedrock-setup-en.md)) | AWS |
| Google Gemini | API key from [Google AI Studio](https://aistudio.google.com/) | Google |
| OpenAI | API key, or the address and key of an OpenAI-compatible server | OpenAI or that server |
| Ollama | A running [Ollama](https://ollama.com/) server with a chat model and an embedding model | No one, if it runs on your computer |

1. In Obsidian, open **Settings → Community plugins → Browse**, search for **Agent LLMs**, then install and enable it.
2. Open **Settings → Agent LLMs**. Choose the **AI backend**, add its key or server address, and pick a chat model and an embedding model. The interface starts in English; to change it, set **Language** and restart Obsidian.
3. Run **Index vault** from the command palette. It shows how many notes it will send to the embedding model and waits for you to confirm.
4. Run **Open assistant** and ask about something you wrote, for example `What did I decide about the backup plan in my notes?`

The answer streams into the right sidebar with the paths of the notes it used.

<details>
<summary>Install with BRAT or by hand</summary>

**BRAT**: install [BRAT](https://github.com/TfTHacker/obsidian42-brat), add `https://github.com/TeiNam/obsidian-agent-llms` in its settings, then enable the plugin.

**By hand**: download `main.js`, `styles.css`, and `manifest.json` from the [latest release](https://github.com/TeiNam/obsidian-agent-llms/releases/latest), copy them to `.obsidian/plugins/agent-llms/` in your vault, and enable the plugin under **Settings → Community plugins**.

Coming from the old `ai-assistant` plugin ID (before 0.4.0)? Read [Upgrading from an earlier version](docs/guide-en.md#upgrading-from-an-earlier-version) first.

</details>

## How a request flows

<div align="center">

<img src="docs/assets/workflow.en.svg" alt="You ask in the sidebar and the AI model decides what it needs. For a question about your notes it searches and reads the vault first; for a general question it writes straight away. If the result changes a note, you approve or deny it: an approved change is made with an undo copy, and a denied one is skipped. Then you read the answer with note paths." width="800">

</div>

One answer can go through this loop up to 10 times. MCP tools ask for approval in the same way. Commands you start yourself from the palette, such as **Synthesize topic**, write to the wiki folder without asking again.

## Things to ask

| Ask | What happens |
|---|---|
| `Summarize this month's daily notes` | Finds the notes by date and reads them in full, up to 50 per call |
| `Which notes have status = active and a date after 2026-12-01?` | Filters by frontmatter properties |
| `Add these action items to the open note` | Shows the edit, then writes it after you approve |
| `Make a wiki note about our caching decisions` | Collects related notes into one page (needs Second Brain) |

## Privacy and network use

The plugin has no analytics or tracking. It sends and reads the following:

- **To the AI backend you choose**: your messages, attached files, and any note text the assistant reads. The note you have open is attached by default; turn this off with **Auto-attach active note**. Indexing sends the text of your notes and of `.txt`, `.csv`, `.json`, and `.html` files to the embedding model of the same backend.
- **To other addresses**: web pages you clip, and `cdn.buymeacoffee.com`, which serves the sponsor button image in settings and in the update notice. MCP servers you add can make connections of their own.
- **Outside the vault (desktop only)**: if you enter an AWS profile, the AWS SDK reads `~/.aws` and may run that profile's `credential_process`. The plugin also reads the key file that versions before 0.8.0 stored in Obsidian's app data folder, once per vault, and starts the MCP server commands you configure.
- **Keys**: AI backend keys are kept in Obsidian's keychain, not in the vault. Values you put in an MCP server's `env` are saved as plain text in the vault's `.obsidian/plugins/agent-llms/mcp.json`.

Full list, including clipboard and environment variables: [Network use and system access](docs/privacy-en.md).

## Documentation

- [Guide](docs/guide-en.md): every feature, backend settings, reasoning effort, how chat reads your vault, MCP servers
- [Graph RAG & Second Brain](docs/second-brain-en.md): how search ranks notes, and the wiki tools
- [Bedrock setup](docs/bedrock-setup-en.md): keys, model access, and IAM permissions
- [Mobile support](docs/mobile-support.md) (Korean only)

Found a bug or have an idea? Open an [issue](https://github.com/TeiNam/obsidian-agent-llms/issues).

## License

[MIT](LICENSE)
