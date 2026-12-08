# Bedrock Authentication Setup Guide

This guide describes **1.0.0**. See the [README](../README.md) for installation and basic usage.

On PC, choose one of two tabs in the **Authentication** row of the Bedrock settings. Mobile shows no tabs and uses only the Bedrock API key.

| Tab | Method | Settings | Platform |
|---|---|---|---|
| **SSO / Roles Anywhere (PC)** | IAM Roles Anywhere, then IAM Identity Center (SSO) | **Roles Anywhere profile** — name of a `~/.aws/config` profile that runs `aws_signing_helper` via `credential_process`<br>**SSO profile** — name of an SSO profile in `~/.aws/config`. Run `aws sso login --profile <name>` first | PC |
| **API key** | Bedrock API key (bearer token) | **Bedrock API key** | PC and mobile |

- Only the selected tab's fields are shown. The plugin authenticates only with the selected method. If it fails, the plugin does not switch to the other tab, so requests never go out under an account you did not pick.
- In the profile tab, the Roles Anywhere profile is tried first. The SSO profile is tried when the Roles Anywhere profile is empty or fails.
- If you never chose a tab, the plugin starts on the profile tab when a profile is already entered, and on the API key tab otherwise.
- Request errors such as access denied or throttling are not retried with another method.
- Only the profiles entered in settings are used. The plugin never falls back to the SDK default credential chain (`[default]` profile, environment variables, IAM roles).

Example: to share the Roles Anywhere profile used by Claude Code (`AWS_PROFILE`) or Codex (`profile`), enter the same profile name.

```ini
[profile coding-agents]
credential_process = /path/to/aws_signing_helper credential-process --certificate /path/client.crt --private-key /path/client.key --trust-anchor-arn <trust-anchor-arn> --profile-arn <profile-arn> --role-arn <role-arn>
```

Profile names are not secrets, so they are stored in the vault `data.json` and synced. Certificates and SSO sessions must exist on each PC.

## Prerequisites

| Item | Requirement |
|---|---|
| AWS account | Access to the models you intend to use in the selected region |
| IAM permissions | The invocation, listing, and API-key permissions below; see section 1 for first-use setup |
| Plugin | Obsidian 1.13.2+, desktop and mobile |

```
bedrock:InvokeModelWithResponseStream
bedrock:InvokeModel
bedrock:ListFoundationModels
bedrock:ListInferenceProfiles
bedrock:CallWithBearerToken
```

`bedrock:ListInferenceProfiles` is required. Chat models are selected from a dropdown only, so without this permission the list will be empty and you will not be able to choose a model.

## 1. Check Model Access

In commercial AWS Regions, model access is enabled by default with the required AWS Marketplace permissions. The first invocation of a third-party model starts subscription automatically. Anthropic models also require first-time use-case details. An administrator with the necessary permissions can prepare model access first; see the [official AWS model-access guide](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html) for the requirements.

You need at least one chat model and one embedding model. The embedding model is used for vault indexing (Graph RAG). The plugin supports Amazon Titan and Cohere Embed families.

To verify from the terminal:

```bash
aws bedrock list-foundation-models \
  --region ap-northeast-2 \
  --by-output-modality EMBEDDING \
  --query 'modelSummaries[].modelId' \
  --output table
```

This lists embedding models in the region; it does not prove invocation permission or subscription status. Configure AWS CLI authentication separately from the plugin. The filter follows the [official CLI reference](https://docs.aws.amazon.com/cli/latest/reference/bedrock/list-foundation-models.html).

## 2. Issue an API Key

In the AWS Console, navigate to Bedrock → **API keys** and issue a key.

There are two types:

| Type | Validity | Use case |
|---|---|---|
| Short-term | Until session expiry, up to 12 hours | AWS recommends this for production; replacement is manual in this plugin |
| Long-term | Expiration set at issuance, subject to account policy | AWS recommends this for exploration only |

The plugin does not refresh keys automatically. Choose the key type and lifetime using the [official AWS API-key guide](https://docs.aws.amazon.com/bedrock/latest/userguide/api-keys.html), then replace the secret's value in the keychain when a key expires.

Keys are shown only once, immediately after issuance. Copy it then.

> A short-term key inherits its issuing IAM principal's permissions; a long-term key uses its associated IAM user's permissions. Check the required model invocation and listing permissions, including authorization for `bedrock:CallWithBearerToken`.

## 3. Configure the Plugin

1. Open Settings → **Agent LLMs**
2. Set **AI Backend** to `Bedrock`
3. On PC, choose a tab in **Authentication**. Mobile has no tabs; only the API key works there
4. In the **SSO / Roles Anywhere (PC)** tab, enter `~/.aws/config` profile names in **Roles Anywhere profile** and/or **SSO profile**. One is enough. In the **API key** tab, select or create a secret that holds the issued key in **Bedrock API Key**
5. Enter your target **AWS Region** (e.g., `ap-northeast-2`). Short-term keys work only in the region where they were generated. To use GPT Sol models, choose `us-east-1`
6. Choose from the **Bedrock Chat Model** and **Bedrock Embedding Model** dropdowns

If the model dropdowns are empty, see Troubleshooting below. Obsidian 1.13+ settings search can also find the settings shown for the current backend.

### Key Storage and Migration

API keys are kept in Obsidian's keychain (Settings → Keychain), on desktop and mobile alike. When you select or create a secret in **Bedrock API Key**, the vault's `data.json` stores only that secret's name. Secrets in the keychain are stored per vault and per device.

Keys saved by earlier versions are moved into the keychain the first time a vault loads, and selected as a secret named `agent-llms-bedrock-key`. The earlier desktop credential file (`agent-llms-credentials.json` under Electron's `userData`) is shared by the other vaults on the same computer, so it is left in place; a vault that has moved its keys does not read it again. If the OS keychain is locked and the file cannot be decrypted, the move is retried on the next start. See also the [mobile setup guide (Korean)](mobile-support.md).

Keys left in the vault's `data.json` by older versions are **removed only after they are moved into the keychain**. Mobile preserves unreadable desktop ciphertext for desktop migration and never uses it as an API key. Until the move succeeds, those older keys can remain in the vault and be synced.

## Using Multiple Devices

**Create a secret with the same name on each device and vault, and select it in settings.** Only the secret's name is synced, so with the same name each device uses the value in its own keychain. When a key expires or is rotated, change the secret's value in the keychain.

| Item | Synced | Action |
|---|---|---|
| API key value (secret in the keychain) | ✗ (intentional) | Create a secret with the same name on each device and vault |
| Name of the selected secret | ○ (when vault is synced) | Automatic |
| Plugin settings (model, region) | ○ (when vault is synced) | Automatic |
| Vault index | ○ | See below |

You can use the same key on multiple devices, or issue a separate key per device. **Issuing per device lets you revoke only the lost device's key if one is compromised.**

### The Vault Index Is Shared Across Devices

When you sync your vault, `.agent-llms-index.json` and its backup `.agent-llms-index.json.bak` move with it. They contain embedding vectors and can each reach tens of MB.

The plugin writes the backup first and the index second, so one complete copy survives an interrupted save. If it cannot read either file (for example, the sync is still downloading it), it stops saving instead of overwriting the file with an empty index, and shows a notice. Running **Index vault** reads the file again and rebuilds it only if it still fails.

**If the embedding model is the same,** search works immediately on a new device without re-indexing. The plugin decides using an embedding signature of the form `{provider}:{model ID}` (e.g., `bedrock:amazon.titan-embed-text-v2:0`).

**If the embedding model differs per device,** the signature mismatch discards stale vectors, and you are told to re-index. In the meantime, search falls back to keyword matching. Keep the embedding model the same across devices to avoid this.

If your sync tool is configured to exclude dotfiles, the index will not move. In that case, index once on the new device.

## Troubleshooting

### `Bedrock AWS profile authentication failed: [profile] …`

The **SSO / Roles Anywhere (PC)** tab is selected and every configured profile failed to provide credentials. Check the per-profile cause in brackets.

- `Could not resolve credentials using profile` — no profile with that name exists in `~/.aws/config`
- Roles Anywhere — check the `aws_signing_helper` path in `credential_process`, the certificate and private key paths, and the ARNs. `aws sts get-caller-identity --profile <name>` must succeed in a terminal
- SSO — if the session expired, run `aws sso login --profile <name>` again

### `Bedrock AWS profile is empty. …`

The **SSO / Roles Anywhere (PC)** tab is selected but both profile fields are empty. Enter a Roles Anywhere or SSO profile, or switch to the **API key** tab.

### `Bedrock API 키가 설정되지 않았습니다` (Bedrock API key is not configured)

The **API key** tab is selected (or you are on mobile) but no secret is selected. Select a secret that holds the key, or on PC switch to the profile tab. The plugin **intentionally fails** when the selected method has no credentials — falling back to the AWS SDK's default credential chain could silently pick up the `[default]` profile in `~/.aws/credentials`, environment variables, or IAM roles, sending your notes and charges to an account you did not choose.

If this appears even though a secret is selected, check that a secret with that name exists in the keychain of this device and vault. Only the secret's name is synced; its value is separate for each device and vault.

### Model Dropdowns Are Empty

Check three things:

1. Region and key — the model must be offered in the selected region; a short-term key must match its issuing region
2. Key validity — check expiry, deactivation, and permission to use `bedrock:CallWithBearerToken`
3. Permissions — the chat list requires `bedrock:ListInferenceProfiles`, the embedding list requires `bedrock:ListFoundationModels`

Models can only be selected from dropdowns, so without list permissions you cannot configure a model. Add the permissions to your IAM policy.

### `ExpiredTokenException` or `401`

Check key expiry, deactivation, and region, then replace the key with a valid one. Short-term keys expire with the session or after 12 hours at most; the plugin does not refresh them.

### `AccessDeniedException`

Check the IAM principal's invocation permissions and authorization for `bedrock:CallWithBearerToken`. Also check third-party model subscription, Anthropic first-time use-case submission, and explicit organization policy denies using the [official model-access guide](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html).

### `ValidationException` (when calling embedding)

You may have selected an unsupported embedding model. The plugin implements request/response schemas only for Amazon Titan and Cohere Embed families. The dropdown exposes only supported models, but if a different model ID is saved in an old config, this error can occur.

### Search Results Are Wrong After Changing the Embedding Model

When embedding dimensions change, existing vectors cannot be compared. The plugin detects this, discards old vectors, and tells you to re-index. Follow the prompt and re-index the vault. Until then, search falls back to keyword matching.

## Network Usage

| Target | Purpose |
|---|---|
| `bedrock-runtime.{region}.amazonaws.com` | Chat and embedding calls |
| `bedrock.{region}.amazonaws.com` | Model list queries |

See the storage section above for migration and save failures. Note text included in chat and indexing requests is sent to Bedrock. No data is sent to third-party analytics or tracking services.
