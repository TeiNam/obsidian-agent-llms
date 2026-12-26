# Network use and system access

[← Back to README](../README.md)

[English](privacy-en.md) | [한국어](privacy-kr.md) | [日本語](privacy-ja.md)

What the plugin sends, reads, and runs, as of **1.1.1**.

## Network Usage

This plugin makes network requests to the following external services:

- **AWS Bedrock API** — When using the Bedrock backend, requests are sent to AWS Bedrock endpoints for chat, embedding, and model listing. The specific region endpoint depends on your configured AWS Region (e.g., `bedrock-runtime.us-east-1.amazonaws.com`). With an SSO profile, the AWS SDK also contacts IAM Identity Center for temporary credentials.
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
- **Filesystem access outside the vault** (Node `fs`) — When you enter an AWS profile for Bedrock, the AWS SDK reads that profile from `~/.aws` (including the SSO cache) and runs its `credential_process` command if it has one. Earlier versions kept AI backend keys encrypted in `agent-llms-credentials.json` under Electron's `userData` directory. The plugin reads that file once per vault to move the keys into Obsidian's keychain, and does not modify or delete it. Credential files of legacy plugin IDs are copied within the same directory first. MCP executable lookup uses Node's `spawn` and `PATH`.
- **Environment variables** — Only `PATH`, `HOME`, `USERPROFILE`, `APPDATA`, `LOCALAPPDATA`, `SYSTEMROOT`, `SYSTEMDRIVE`, `COMSPEC`, `PATHEXT`, `TMPDIR`, `TMP`, `TEMP`, `LANG`, `LC_ALL`, and `LC_CTYPE` are inherited by default. Per-server `env` overrides are then applied. Other tokens and runtime options are not passed automatically. A server controls how it uses or transmits values explicitly provided to it.
- **Vault enumeration** — Search, Graph RAG indexing, Second Brain, and file selection use Obsidian's file-list APIs. Indexing splits notes and supported text attachments into chunks and **sends them to the configured embedding API**. Attached files and notes, and tool-read content, can also enter model requests. Remote endpoints receive this content; local Ollama keeps these requests on the device.
- **Clipboard** — Written when you press a message's copy button and read when you paste into chat. Success appears only after the write completes; failures show a notice.

See the [mobile support guide (Korean)](mobile-support.md) for mobile behavior and validation, and the [changelog](../CHANGELOG.md) for earlier changes.

## Verifying a release

Release assets from `0.7.6` onward carry GitHub artifact attestations, so you can confirm they were built from this repository:

```bash
gh attestation verify main.js --repo TeiNam/obsidian-agent-llms
```
