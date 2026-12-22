// 업데이트 안내 창 문구 — 이번 버전(latest, 1.1.0)·1.0.6(v106)·1.0.5(v105)·1.0.2(v102)·1.0.1(previous)의 변경과 CHANGELOG 1.0.0 의 전체 변경을 사용자 말로 간추린다.
import type { Locale } from "./types";

export const UPDATE_NOTICE_I18N = {
  en: {
    title: "Agent LLMs 1.1.0 update",
    intro: "1.1.0 rebuilds P.A.R.A organization. Every run now suggests where your folders and notes belong, and the P.A.R.A folders are created if they are missing. Below that are the changes in 1.0.6, 1.0.5, 1.0.2, and 1.0.1, and everything that changed in the 1.0.0 major update, which focused Agent LLMs on AI chat and the LLM wiki (knowledge base). The changes from 1.0.3 and 1.0.4, which were not released separately, are under 1.0.5.",
    latest: {
      heading: "Changed in 1.1.0",
      sections: {
        para: {
          heading: "P.A.R.A organization",
          items: {
            run: "Settings → Vault → Organize with P.A.R.A now suggests moves every time you run it: top-level folders outside P.A.R.A, notes that look misplaced, and notes that have no place yet (at the vault root, in your new-note folder, or directly inside the Projects, Areas, or Resources folder). It replaces the old setup, which only sorted notes at the vault root.",
            misplaced: "A note looks misplaced when most of its closest notes in the index sit in one other subfolder. This needs the vault index, and notes without an index vector are skipped.",
            roots: "Your P.A.R.A folders are found by name, so Projects, 1 - Projects, and 03 자료 all work. Missing ones are created as 01. Projects, 02. Areas, 03. Resources, and 04. Archives when you apply. If two top-level folders match the same category, the run does not start and lists them.",
            protect: "Folders and files that plugins use stay where they are: this plugin's folders, the folders and files set in Obsidian's templates, daily notes, unique notes, and attachment settings, the folders and files named in the settings of every installed plugin, and top-level folders named after a plugin. Nothing is ever moved into Archives. You choose what to archive.",
            review: "The review screen lists Folders and Notes separately and shows the AI's reason for each suggestion. Every box starts unchecked, and you can stop a run while it works. When there is nothing to suggest, the heading says why, for example that AI calls kept failing and the run stopped.",
            undo: "The Undo last AI change command reverts P.A.R.A moves, even a whole folder of any size. If one move fails, the rest still go through, and the notice says how many could not be moved. A name that differs only in upper and lower case counts as already taken.",
            ai: "The AI receives each note's path, title, and first 1,500 characters, the candidate folder paths with the titles of up to 5 nearby notes, and for a folder, its name and up to 10 recent note titles. One run makes at most 200 AI calls.",
          },
        },
      },
    },
    v106: {
      heading: "Changed in 1.0.6",
      sections: {
        secondBrain: {
          heading: "Second Brain",
          items: {
            progress: "Commands that run a Second Brain tool (synthesize, challenge, connect, and others) show a notice while they run and close it when they finish. Running the same command again while it runs no longer starts a second run; a notice says it is already running.",
            gapReport: "When Refresh knowledge gap report finds gaps, it opens the report right after writing it.",
            tools: "While Second Brain is off, its 8 tools are no longer sent to the chat model. Their descriptions took about 1,000 tokens of every request.",
          },
        },
        fixed: {
          heading: "Fixed",
          items: {
            export: "Exporting a chat to the vault left out the limit, cut-off, and error notices at the end of answers. They are now written under each answer, as when the chat is reopened.",
            ollamaNotice: "When Ollama's context was too small, such as 4K or 8K, a notice that the tool results had grown too large appeared next to the context warning and pointed to the wrong fix. Now only the context warning appears, and it stays when the chat is reopened or exported.",
            ollamaStop: "Stopping an answer cleared the detected Ollama context length, so the context ring measured against 128K until the next answer. The length read before is now kept.",
          },
        },
      },
    },
    v105: {
      heading: "Changed in 1.0.5",
      sections: {
        reading: {
          heading: "Reading many notes and PDFs",
          items: {
            readNotes: "A new read_notes tool reads up to 50 notes in one call. Summarizing a month of daily reports no longer runs into the 10-round tool limit. Each note is numbered with its path, and notes that could not be read are listed first.",
            summary: "To summarize, compare, or review a folder, a project, or a period, chat finds every note in the set and reads them all with read_notes, over several calls if they do not fit in one.",
            period: "Questions about a period find notes by the date they record, in the file name or a frontmatter date, instead of by when the file was last modified. Editing old reports later no longer moves them all into that day.",
            pdf: "read_note and read_notes read PDFs in your vault as text on all four backends, with a [p. N] mark on each page. read_note can read only some pages, such as 3-10. PDFs whose Korean, Chinese, or Japanese text could not be read before are now read. Pages without text, such as scanned pages, are skipped and do not use up the reading limit, and a PDF with no text at all is reported as unreadable. Images, recordings, videos, and archives are not read as garbled text.",
            limits: "How much is read follows the selected model's context window: on a 1M-token model, about 200,000 characters per note and about 400,000 per call, and about 23,000 and 46,000 on a 128K-token model. Attached text files used to send only their first 8,000 characters.",
            longNote: "A note longer than that is cut, and the result says where it stopped, so read_note can continue from there (offset) or read one heading. A long section or PDF page continues the same way.",
            memory: "Even when one answer uses more than 10 tools, the next turn can see which notes were requested and what came back. Up to 50 tool calls per answer are kept in the conversation, with an excerpt of each result. Results cut for lack of room are marked as cut, and calls skipped for lack of room are not counted as used.",
          },
        },
        models: {
          heading: "Model limits",
          items: {
            maxTokens: "The Max tokens setting is gone. Answers can be as long as the model allows (128K tokens on the Claude 5 and GPT-6 families). A custom OpenAI-compatible server (Base URL) applies its own default length.",
            ollama: "Before each answer, chat asks Ollama which context length it loaded the model with (by default 4K, 32K, or 256K depending on GPU memory) and fits the conversation, note reading, and answer length to it. If that context cannot hold even the instructions and tool descriptions, a note above the answer explains how to raise it to 64K or more.",
            window: "The Claude 5 family (Opus, Sonnet, Haiku 5.5, Fable 5.2) is treated as having a 1M-token context and the GPT-6 family 1.05M, so long conversations are no longer trimmed early at 200K or 128K.",
            tokens: "Tokens are counted by script: one token per Korean, Chinese, or Japanese character and one per 2.5 characters of English. Conversations in those languages used to be counted at about half their real size or less, so a request could overflow the context.",
            history: "In a long conversation, older messages are trimmed to leave room for one read_notes call, so reading notes late in a long chat does not hit the context limit right away.",
          },
        },
        fixed: {
          heading: "Fixed",
          items: {
            contextOverflow: "When reading many notes made one answer's tool results larger than the context, the whole request was rejected and what had been read was lost. Now the result that does not fit is cut, the remaining calls are skipped, and chat answers from what it read, with a note below the answer.",
            errorAfterTools: "When a request failed after tools had run, for example with a server error, the answer was not saved, so the next turn did not know which notes had been read. Now the error is shown, and the text and tool calls received so far are kept, including the text of an answer cut off mid-way. If the last answer after a limit fails, its error is shown with the limit notice.",
            attachments: "Attaching a PDF or an image no longer wipes the earlier conversation. Attachment bytes were counted as characters, so one 200 KB PDF counted as 830,000 tokens.",
            toolFailures: "When reading several notes in one response hit three failed calls in a row (for example, missing paths), the remaining calls were dropped and chat stopped without an answer. Now it runs the calls already requested and answers once more from what it found, with a note below the answer.",
            truncated: "An answer cut off at the model's output limit, or stopped by Bedrock at the context limit, now says so. After the tool round limit, a cut-off final answer no longer claims it answered from what was found.",
            dateRange: "Frontmatter range filters (>, >=, <, <=) now compare YYYY-MM-DD dates, so date >= 2026-12-01 works. A value that is neither a number nor a date is reported instead of silently matching nothing.",
            codeComment: "When a heading had the same name as a # comment line inside a code block, search results quoted the comment line as that heading's text. Fixed.",
            listFiles: "list_files returns vault paths instead of bare names, so the model no longer guesses the path to pass to read_note.",
            newChat: "Starting a new chat or opening a past chat while an answer was being written put that answer into the other chat. Now the answer stops and stays out of the other chat.",
            stop: "Pressing Stop while read_notes or a PDF was being read kept reading to the end. It now stops before the next note or page.",
            notices: "Reopening a chat showed no limit or error notices, so a cut-off or failed answer looked complete. Answers saved from 1.0.5 on show them again.",
            dateList: "A list of dates in frontmatter matched a range when one date met the start and another met the end. Now one date must fall within the whole range, and impossible dates such as 2026-02-30 are reported.",
            estimates: "The estimate shown before indexing the vault counted Korean, Chinese, and Japanese notes at about 40% of their tokens, and the context ring counted attached PDFs about five times higher than what is sent. Both now count the same way chat does.",
          },
        },
      },
    },
    v102: {
      heading: "Changed in 1.0.2",
      sections: {
        rag: {
          heading: "Improved vault search in chat (RAG)",
          items: {
            routing: "General questions, such as explaining a concept, writing code, or everyday questions, are answered directly without searching the vault. If your notes might add something, the reply ends with a one-line offer to look in the vault.",
            vaultQuestions: "The vault is searched when you ask about your own records, decisions, people, or projects, or mention your notes or vault. If you want it to search, say \"in my notes\" or \"in my vault\". When an answer mixes your notes and general knowledge, it says which part came from where.",
            excerpt: "Search results show up to 2,000 characters of the matched text instead of 500. When the section that contains the match fits within that length, the whole section is shown, so more questions are answered without opening the note.",
            budget: "With more than 10 results, each result is shortened so that one search does not grow too large (to no less than 500 characters).",
            section: "The AI is told to read a note only when the search results are not enough. When it passes the heading shown with a result, only that section is read. This keeps long notes from using up the tool round limit.",
          },
        },
        fixed: {
          heading: "Fixed",
          items: {
            roundLimit: "A long research request without attached notes no longer stops without an answer when tool calls reach the 10-round limit. It answers once more from what it found so far, with a note below the answer that the limit was reached. If it still cannot finish, it asks you to send another message to continue.",
            headingLine: "When the search term was on a heading line, search results named the previous section or a cut-off heading. They now name that heading.",
            codeComment: "`#` comments inside code blocks, such as shell or Python comments, are no longer reported as headings.",
            codeStyler: "The built-in system prompt no longer mentions the Code Styler plugin. Its recommendation was removed in 1.0.0.",
          },
        },
      },
    },
    previous: {
      heading: "New in 1.0.1",
      items: {
        guide: "Settings → Second Brain now starts with the steps to build the LLM wiki and a button that opens the full guide. The README and the Second Brain guide have a quick start too.",
      },
    },
    majorHeading: "1.0.0 major update",
    sections: {
      removed: {
        heading: "Removed",
        items: {
          todo: "To-Do notes, daily retrospectives, To-Do archive cleanup, and the recommended plugin suggestions (Code Styler, Tasks).",
          unused: "Unused settings and leftover code.",
        },
        note: "These were removed to focus on AI chat and the LLM wiki. Your existing To-Do notes stay in your vault. Nothing was deleted.",
      },
      added: {
        heading: "New",
        items: {
          wikiLinks: "A command suggests links for every wiki note, connecting it to the notes closest in meaning. Only the links you approve are written, and there is a Select all option.",
          catchUp: "When the app starts, notes changed while it was closed are indexed. If more than 100 changed, you are only notified.",
          pauseIndex: "Vault indexing can be stopped between notes and later resumes where it left off.",
          estimate: "Before indexing 100 or more notes, you see the estimated notes, requests, and tokens and can decide.",
          diff: "The tool confirmation shows a line-by-line preview of what will change.",
          cancelTools: "The stop button also cancels running tools and MCP calls, and closes an open approval prompt.",
          memory: "The model remembers the tools it used, their results, and attached file paths in later turns, even in reopened chats.",
          historySearch: "Chat history search looks through whole conversations, not just titles and first questions.",
        },
      },
      changed: {
        heading: "Changed",
        items: {
          para: "P.A.R.A organization now proposes moves for notes at the vault root and applies only the ones you approve. Moves can be undone, and empty folders are kept.",
          bedrockAuth: "Bedrock authentication is chosen with tabs (SSO / Roles Anywhere or API key) and uses only the chosen method. A failed profile no longer switches to the API key. Mobile shows the API key only.",
          chatModels: "The chat model list shows every GPT 6+ version and the latest model of each Claude family. New installs default to GPT-6 Luna, and your chosen model is kept.",
          gemini: "Gemini 4 and the new 3.x models are listed, Gemini 4 Neon is the new default, and only supported reasoning levels are shown.",
          embedding: "The retired text-embedding-004 model is switched to gemini-embedding-2 automatically, and you are asked to re-index.",
          confirm: "Tools that change notes, and MCP tools, ask before they run by default, including for existing users. You can turn this off in settings.",
          undo: "Undoing AI changes keeps links and open tabs intact, and can skip a conflicting entry to undo earlier ones.",
          linkSpeed: "Link suggestions no longer freeze large vaults. They show progress and can be canceled.",
          indexFile: "The index file is stored compressed (about a quarter of the size), with a backup and periodic saves during indexing.",
          contextLimit: "Chat trimming and the usage display use each model's own context limit.",
          searchSpeed: "Search is faster.",
          wikiFiles: "The wiki's index, log, and Knowledge Gaps files are no longer indexed or cited in answers.",
          language: "Text that used to appear only in Korean, such as reports, notifications, and search results, now follows your language (English, Korean, Japanese).",
          humanize: "The Korean writing skill was rewritten with clearer rules that avoid over-editing.",
          libraries: "Libraries were updated and their vulnerabilities fixed.",
        },
      },
      fixed: {
        heading: "Fixed",
        items: {
          tags: "Tag generation no longer erases the note body or text typed in the meantime.",
          indexFile: "An index file that fails to load is no longer overwritten with an empty index. The backup is used, and save failures are reported.",
          stop: "Stopping a reply no longer shows an error, and the partial answer is kept.",
          regenerate: "Regenerate also sends attached and open notes.",
          errors: "OpenAI timeouts and unreadable AI responses show a clear error, and Gemini no longer retries requests that cannot succeed.",
          openaiCompat: "Models can be selected on OpenAI-compatible servers (vLLM, LM Studio, OpenRouter, and others), or typed in directly.",
          reindex: "Renamed or edited notes reuse unchanged parts when re-indexed, and partly failed notes are retried next time.",
          sync: "Settings changed on another device are reloaded, and keys changed in the keychain take effect right away.",
          scheduler: "The scheduler no longer overwrites the wiki index with an empty one and logs only real changes.",
          chatSave: "With chat saving off, sessions are not saved. Reopened chats are updated in place, and failed questions are kept.",
          mcpText: "Korean and other multi-byte text in MCP results is no longer garbled, and very long results are trimmed.",
          editNote: "Note edits that change nothing are no longer reported as successful.",
          synthPath: "Topics with a slash in the name now create the synthesis note directly in the wiki folder.",
          keyImport: "Importing old API keys is marked done only after settings are saved.",
        },
      },
      security: {
        heading: "Security",
        items: {
          images: "External images and resources in model replies are not loaded, so note content cannot leak through image URLs. Code blocks run by other plugins are shown as plain code.",
          geminiKey: "The Gemini API key is sent in a request header instead of the URL.",
          baseUrl: "A base URL is checked and saved only when you finish typing, so no request with your API key goes to a half-typed address.",
        },
      },
    },
    changelog: "Full changelog",
    ok: "Got it",
    sponsor: "If Agent LLMs helps you, please consider supporting its development.",
  },
  ko: {
    title: "Agent LLMs 1.1.0 업데이트 안내",
    intro: "1.1.0은 P.A.R.A 정리를 새로 만든 업데이트입니다. 이제 실행할 때마다 폴더와 노트가 어디에 있어야 할지 제안하고, P.A.R.A 폴더가 없으면 만듭니다. 그 아래에 1.0.6, 1.0.5, 1.0.2, 1.0.1의 변경, 그리고 AI 채팅과 LLM 위키(지식 베이스)에 집중하도록 크게 바꾼 1.0.0의 변경을 모두 정리했습니다. 따로 내지 않은 1.0.3과 1.0.4의 변경은 1.0.5에 들어 있습니다.",
    latest: {
      heading: "1.1.0에서 바뀐 것",
      sections: {
        para: {
          heading: "P.A.R.A 정리",
          items: {
            run: "설정 → 볼트 관리 → P.A.R.A 정리하기는 이제 실행할 때마다 이동을 제안합니다. P.A.R.A 밖의 최상위 폴더, 자리가 맞지 않아 보이는 노트, 아직 자리가 없는 노트(볼트 루트, 새 노트 폴더, Projects·Areas·Resources 폴더 바로 안)가 대상입니다. 볼트 루트의 노트만 분류하던 예전 설정을 대신합니다.",
            misplaced: "색인에서 가장 가까운 노트 대부분이 다른 하위 폴더 한 곳에 있으면 자리가 맞지 않아 보이는 노트로 봅니다. 볼트 색인이 필요하고, 색인 벡터가 없는 노트는 건너뜁니다.",
            roots: "P.A.R.A 폴더는 이름으로 찾아서 Projects, 1 - Projects, 03 자료 모두 알아봅니다. 없는 폴더는 적용할 때 01. Projects, 02. Areas, 03. Resources, 04. Archives로 만듭니다. 같은 분류에 해당하는 최상위 폴더가 둘이면 실행하지 않고 그 폴더를 보여 줍니다.",
            protect: "플러그인이 쓰는 폴더와 파일은 옮기지 않습니다. 이 플러그인의 폴더, Obsidian 템플릿·일일 노트·고유 노트·첨부 파일 설정에 지정한 폴더와 파일, 설치된 모든 플러그인의 설정에 적힌 폴더와 파일, 플러그인 이름과 같은 최상위 폴더입니다. Archives로는 아무것도 옮기지 않으니 보관할 것은 직접 고르세요.",
            review: "검토 화면은 폴더와 노트를 나눠 보여 주고, 제안마다 AI가 든 이유를 보입니다. 체크박스는 모두 비어 있고, 실행 중에는 중지할 수 있습니다. 제안이 하나도 없으면 머리말이 이유를 알려 줍니다. 예를 들어 AI 호출이 계속 실패해 멈췄다고 알립니다.",
            undo: "마지막 AI 변경 되돌리기 명령으로 P.A.R.A 이동을 되돌립니다. 폴더를 통째로 옮긴 것도 크기와 상관없이 되돌립니다. 이동 중 한 항목이 실패해도 나머지는 옮기고, 옮기지 못한 개수는 알림에 적습니다. 대소문자만 다른 이름도 이미 있는 이름으로 봅니다.",
            ai: "AI에는 노트의 경로, 제목, 본문 앞 1,500자, 후보 폴더 경로와 그 안의 가까운 노트 제목(최대 5개), 폴더를 판단할 때는 폴더 이름과 최근 노트 제목(최대 10개)을 보냅니다. AI 호출은 한 번 실행에 200번 이하입니다.",
          },
        },
      },
    },
    v106: {
      heading: "1.0.6에서 바뀐 것",
      sections: {
        secondBrain: {
          heading: "Second Brain",
          items: {
            progress: "Second Brain 도구를 돌리는 명령(주제 종합·주장 반박·두 주제 연결 등)은 도는 동안 진행 알림을 띄우고, 끝나면 닫습니다. 도는 중에 같은 명령을 다시 부르면 한 번 더 돌리지 않고 이미 실행 중이라고 알립니다.",
            gapReport: "지식 공백 리포트 갱신 명령이 공백을 찾으면 리포트를 쓴 뒤 바로 엽니다.",
            tools: "Second Brain이 꺼져 있으면 그 도구 8개를 채팅 모델에 보내지 않습니다. 도구 설명이 요청마다 1,000토큰쯤 차지했습니다.",
          },
        },
        fixed: {
          heading: "고친 점",
          items: {
            export: "대화를 볼트로 내보내면 답 끝의 한도·잘림·오류 안내가 빠졌습니다. 이제 다시 연 대화처럼 답마다 같은 안내를 적습니다.",
            ollamaNotice: "Ollama 문맥이 4K·8K처럼 너무 작으면, 문맥 경고 옆에 '도구 결과가 너무 커졌다'는 안내가 함께 떠서 엉뚱한 해결책을 가리켰습니다. 이제 문맥 경고만 보이고, 대화를 다시 열거나 내보내도 남습니다.",
            ollamaStop: "답을 중지하면 감지한 Ollama 문맥 길이가 비어, 다음 답 전까지 문맥 사용량 고리가 128K 기준으로 보였습니다. 이제 전에 읽은 길이를 그대로 둡니다.",
          },
        },
      },
    },
    v105: {
      heading: "1.0.5에서 바뀐 것",
      sections: {
        reading: {
          heading: "노트 여러 개와 PDF 읽기",
          items: {
            readNotes: "새 read_notes 도구가 노트를 한 번에 50개까지 읽습니다. 한 달 치 일일 보고를 요약해도 도구 호출 한도(10라운드)에 닿지 않습니다. 노트마다 번호와 경로가 붙고, 읽지 못한 노트는 맨 앞에 적습니다.",
            summary: "폴더·프로젝트·기간 단위로 요약·비교·검토를 부탁하면 대상 노트를 모두 찾아 read_notes로 읽습니다. 한 번에 다 들어가지 않으면 나눠 읽습니다.",
            period: "기간을 묻는 질문은 파일 수정 시각이 아니라 노트에 적힌 날짜(파일 이름, 프론트매터 날짜)로 찾습니다. 지난 보고서를 나중에 몰아서 고쳐도 모두 그날 노트로 잡히지 않습니다.",
            pdf: "read_note와 read_notes가 볼트의 PDF를 글로 읽습니다. 네 백엔드 모두에서 되고, 쪽마다 [p. N] 표시가 붙습니다. read_note는 3-10처럼 일부 쪽만 읽을 수도 있습니다. 예전에 한글·한자·가나를 읽지 못하던 PDF도 읽습니다. 스캔한 쪽처럼 글이 없는 쪽은 건너뛰어 읽기 한도를 쓰지 않고, 글이 하나도 없는 PDF는 읽을 수 없다고 알립니다. 이미지·녹음·영상·압축 파일도 깨진 글로 읽지 않습니다.",
            limits: "한 번에 읽는 양은 고른 모델의 문맥 크기를 따릅니다. 1M 토큰 모델이면 노트 하나에 약 20만 자, 한 번에 약 40만 자까지 읽고, 128K 토큰 모델이면 약 2만 3천 자와 4만 6천 자입니다. 텍스트 첨부는 예전에는 파일마다 앞 8,000자만 보냈습니다.",
            longNote: "이보다 긴 노트는 앞부분만 보내고, 어디서 끊겼는지 알려 줍니다. read_note가 그 자리부터(offset) 이어 읽거나 헤딩 하나만 읽습니다. 긴 절과 PDF 쪽도 같은 방법으로 이어 읽습니다.",
            memory: "한 답에서 도구를 10번 넘게 써도 다음 턴의 모델이 어떤 노트를 요청했고 무엇을 받았는지 봅니다. 대화 기록에 답마다 도구 호출을 50개까지 결과 발췌와 함께 남깁니다. 자리가 없어 잘린 결과는 잘렸다고 표시하고, 자리가 없어 실행하지 않은 호출은 쓴 도구로 세지 않습니다.",
          },
        },
        models: {
          heading: "모델 한도",
          items: {
            maxTokens: "설정의 최대 토큰 항목을 없앴습니다. 답은 모델이 낼 수 있는 길이까지 이어집니다(Claude 5·GPT-6 계열은 128K 토큰). OpenAI 호환 서버(Base URL)는 서버의 기본 길이를 따릅니다.",
            ollama: "Ollama는 답하기 전마다 모델을 어떤 문맥 길이로 띄웠는지 묻고(기본값은 GPU 메모리에 따라 4K·32K·256K), 대화·노트 읽기·답의 길이를 그에 맞춥니다. 그 문맥이 지시문과 도구 설명조차 담지 못하면, 64K 이상으로 올리는 방법을 답 위에 알려 줍니다.",
            window: "Claude 5 계열(Opus·Sonnet·Haiku 5.5, Fable 5.2)은 문맥을 1M 토큰, GPT-6 계열은 1.05M 토큰으로 봅니다. 예전처럼 200K·128K에서 긴 대화를 일찍 자르지 않습니다.",
            tokens: "토큰을 글자 종류에 따라 셉니다. 한글·한자·가나는 글자마다 한 토큰, 영문은 2.5자에 한 토큰입니다. 예전에는 한글 대화를 실제의 절반도 안 되게 세어, 요청이 문맥을 넘칠 수 있었습니다.",
            history: "긴 대화에서는 지난 메시지를 덜어 read_notes 한 번에 읽을 자리를 남깁니다. 긴 대화 끝에서 노트를 읽어도 곧바로 문맥 한도에 닿지 않습니다.",
          },
        },
        fixed: {
          heading: "고친 점",
          items: {
            contextOverflow: "노트를 여러 개 읽어 한 답의 도구 결과가 문맥보다 커지면 요청이 통째로 거절돼, 읽은 내용까지 잃던 문제를 고쳤습니다. 이제 넘치는 결과는 자르고 남은 호출은 건너뛴 뒤, 읽은 내용으로 답하고 답 아래에 안내를 붙입니다.",
            errorAfterTools: "도구를 쓴 뒤의 호출이 서버 오류 등으로 실패하면 그 답이 저장되지 않아, 다음 턴의 모델이 어떤 노트를 읽었는지 몰랐습니다. 이제 오류를 보여 주되 그때까지 받은 글과 도구 기록은 남기고, 쓰다 끊긴 답의 글도 남깁니다. 한도 뒤 마지막 답이 실패하면 한도 안내와 함께 그 오류도 보여 줍니다.",
            attachments: "PDF나 이미지를 첨부하면 앞 대화가 모두 지워지던 문제를 고쳤습니다. 첨부 바이트를 글자 수로 세어, 200KB PDF 하나를 83만 토큰으로 잡았습니다.",
            toolFailures: "한 응답에서 노트 여러 개를 읽다 도구가 연달아 3번 실패하면(없는 경로 등) 남은 호출을 버리고 답 없이 멈추던 문제를 고쳤습니다. 이제 그 응답에서 부른 도구까지는 실행하고, 찾은 내용으로 한 번 더 답하며 답 아래에 안내를 붙입니다.",
            truncated: "답이 모델의 출력 한도에 닿거나 Bedrock이 문맥 한도에서 멈춰 끊기면 잘렸다고 알립니다. 도구 한도 뒤 마지막 답이 잘렸을 때도 \"찾은 내용으로 답했다\"고 하지 않습니다.",
            dateRange: "프론트매터 범위 조건(>, >=, <, <=)이 YYYY-MM-DD 날짜끼리도 비교해서, date >= 2026-12-01 같은 조건이 됩니다. 값이 숫자도 날짜도 아니면 조용히 0건을 돌려주지 않고 문제로 알립니다.",
            codeComment: "코드 블록 안의 # 주석 줄과 이름이 같은 헤딩이 있으면, 검색 결과가 주석 줄을 그 헤딩의 본문으로 인용하던 문제를 고쳤습니다.",
            listFiles: "list_files가 이름 대신 볼트 경로를 돌려줘서, 모델이 read_note에 넘길 경로를 짐작하지 않습니다.",
            newChat: "답을 받는 중에 새 대화를 열거나 지난 대화를 불러오면, 그 답이 다른 대화의 기록에 들어가던 문제를 고쳤습니다. 이제 답을 멈추고 다른 대화에 섞지 않습니다.",
            stop: "read_notes나 PDF를 읽는 중에 중지를 눌러도 끝까지 읽던 문제를 고쳤습니다. 이제 다음 노트나 쪽을 읽기 전에 멈춥니다.",
            notices: "대화를 다시 열면 한도·오류 안내가 사라져, 잘리거나 실패한 답이 다 쓴 답처럼 보였습니다. 1.0.5부터 저장한 답은 안내를 다시 보여 줍니다.",
            dateList: "프론트매터의 날짜 목록에서 한 날짜가 시작을, 다른 날짜가 끝을 맞추면 범위에 맞는 것으로 쳤습니다. 이제 날짜 하나가 범위 전체에 들어야 하고, 2026-02-30처럼 없는 날짜는 문제로 알립니다.",
            estimates: "볼트 인덱싱 전에 보여 주는 어림이 한글·한자·가나 노트의 토큰을 40%쯤으로 적게 셌고, 사용량 고리는 첨부한 PDF를 실제로 보내는 양보다 다섯 배쯤 크게 셌습니다. 이제 둘 다 채팅과 같은 잣대로 셉니다.",
          },
        },
      },
    },
    v102: {
      heading: "1.0.2에서 바뀐 것",
      sections: {
        rag: {
          heading: "채팅 볼트 검색(RAG) 강화",
          items: {
            routing: "개념 설명, 코드 작성, 일상 질문 같은 일반 질문에는 볼트를 찾지 않고 바로 답합니다. 노트가 도움이 될 것 같으면 답 끝에 볼트에서 찾아볼지 한 줄로 묻습니다.",
            vaultQuestions: "내 기록·결정·사람·프로젝트를 묻거나 노트나 볼트를 언급하면 볼트를 찾습니다. 찾게 하려면 질문에 \"내 노트에서\", \"볼트에서\"를 넣으세요. 볼트 내용과 일반 지식을 섞어 답할 때는 어느 부분이 어디서 왔는지 밝힙니다.",
            excerpt: "검색 결과가 맞은 부분을 500자가 아니라 최대 2,000자까지 보여 줍니다. 맞은 부분을 담은 절이 이 길이 안에 들어가면 그 절 전체를 보여 줘서, 노트를 다시 열지 않고 답하는 경우가 늘었습니다.",
            budget: "결과가 10개를 넘으면 한 번의 검색 결과가 너무 커지지 않게 결과마다 보여 주는 길이를 줄입니다(최소 500자).",
            section: "검색 결과로 부족할 때만 노트를 읽도록 AI에 지시합니다. 결과에 표시된 헤딩을 넘기면 그 절만 읽습니다. 긴 노트를 통째로 읽느라 도구 호출 한도를 다 쓰는 일이 줄었습니다.",
          },
        },
        fixed: {
          heading: "고친 점",
          items: {
            roundLimit: "노트를 첨부하지 않고 긴 조사를 시켜 도구 호출이 10라운드를 채우면 답 없이 멈추던 문제를 고쳤습니다. 이제 그때까지 찾은 내용으로 한 번 더 답하고, 답 아래에 한도에 닿았다는 안내를 붙입니다. 그래도 답을 마치지 못하면 다시 요청해 이어 가라는 안내가 뜹니다.",
            headingLine: "검색어가 헤딩 줄에 있으면 검색 결과가 앞 절의 헤딩이나 잘린 헤딩 이름을 알려 주던 문제를 고쳤습니다. 이제 그 헤딩을 알려 줍니다.",
            codeComment: "코드 블록 안의 `#` 주석(셸·파이썬 주석 등)을 헤딩으로 알려 주지 않습니다.",
            codeStyler: "기본 시스템 프롬프트에 남아 있던 Code Styler 플러그인 언급을 지웠습니다. 추천 플러그인 안내는 1.0.0에서 뺐습니다.",
          },
        },
      },
    },
    previous: {
      heading: "1.0.1에서 더한 것",
      items: {
        guide: "설정 → Second Brain 맨 위에 LLM 위키를 만드는 순서와 자세한 사용 방법을 여는 버튼이 생겼습니다. README와 Second Brain 문서에도 \"빠르게 시작하기\"를 넣었습니다.",
      },
    },
    majorHeading: "1.0.0 대규모 업데이트",
    sections: {
      removed: {
        heading: "뺀 기능",
        items: {
          todo: "To-Do 노트, 일일 회고, To-Do 아카이브 정리와 추천 플러그인 안내(Code Styler, Tasks)를 뺐습니다.",
          unused: "쓰이지 않던 설정과 코드를 지웠습니다.",
        },
        note: "AI 채팅과 LLM 위키에 집중하려고 뺐습니다. 볼트에 있던 To-Do 노트는 그대로 남아 있습니다. 지운 것은 없습니다.",
      },
      added: {
        heading: "새 기능",
        items: {
          wikiLinks: "위키 노트마다 의미가 가까운 노트를 찾아 링크를 제안하는 명령이 생겼습니다. 승인한 링크만 쓰며, 모두 선택할 수 있습니다.",
          catchUp: "앱을 켜면 꺼져 있는 동안 바뀐 노트만 색인합니다. 100개를 넘으면 알리기만 합니다.",
          pauseIndex: "볼트 색인을 노트 사이에서 멈출 수 있고, 다시 돌리면 남은 노트부터 이어 합니다.",
          estimate: "노트 100개 이상을 색인할 때는 노트·요청·토큰 수를 먼저 보여 주고 묻습니다.",
          diff: "도구 실행 확인 창에서 바뀔 내용을 줄 단위로 미리 봅니다.",
          cancelTools: "중지 버튼이 실행 중인 도구와 MCP 호출도 멈추고, 열린 승인 창을 닫습니다.",
          memory: "모델이 지난 턴에 쓴 도구와 결과, 첨부 파일 경로를 다음 턴에도 기억합니다. 다시 연 대화에서도 같습니다.",
          historySearch: "대화 기록 검색이 제목과 첫 질문뿐 아니라 대화 전체를 찾습니다.",
        },
      },
      changed: {
        heading: "바뀐 점",
        items: {
          para: "P.A.R.A 정리는 볼트 루트의 노트만 이동할 곳을 제안하고, 승인한 것만 옮깁니다. 옮긴 것은 되돌릴 수 있고 빈 폴더는 지우지 않습니다.",
          bedrockAuth: "Bedrock 인증은 탭(SSO / Roles Anywhere 또는 API 키)으로 고르고, 고른 방식으로만 인증합니다. 프로필이 실패해도 더는 API 키로 넘어가지 않습니다. 모바일에서는 API 키만 보입니다.",
          chatModels: "채팅 모델 목록에 GPT 6 이상의 모든 버전과 Claude 계열별 최신 모델이 보입니다. 새로 설치하면 GPT-6 Luna가 기본이고, 이미 고른 모델은 그대로 둡니다.",
          gemini: "Gemini 4와 새 3.x 모델이 목록에 보이고, Gemini 4 Neon이 새 기본 모델입니다. 추론 강도는 모델이 허용하는 값만 보입니다.",
          embedding: "종료된 text-embedding-004 모델은 gemini-embedding-2로 자동으로 바꾸고, 재색인을 안내합니다.",
          confirm: "노트를 바꾸는 도구와 MCP 도구는 기본으로 실행 전에 묻습니다. 기존 사용자도 켜지며, 설정에서 끌 수 있습니다.",
          undo: "AI 변경 되돌리기가 링크와 열린 탭을 지키고, 충돌한 기록은 건너뛰고 그 이전 기록을 되돌릴 수 있습니다.",
          linkSpeed: "링크 제안이 큰 볼트에서도 화면을 멈추지 않습니다. 진행률을 보이며 취소할 수 있습니다.",
          indexFile: "색인 파일을 압축해 약 4분의 1 크기로 저장하고, 백업을 두며 색인 중에도 중간 저장합니다.",
          contextLimit: "대화 자르기와 사용량 표시가 모델별 컨텍스트 한도를 씁니다.",
          searchSpeed: "검색이 빨라졌습니다.",
          wikiFiles: "위키의 목록·기록·Knowledge Gaps 파일은 색인하지 않아 답변 근거로 인용되지 않습니다.",
          language: "리포트, 알림, 검색 결과처럼 한국어로만 나오던 문구가 사용자 언어(영어·한국어·일본어)로 나옵니다.",
          humanize: "\"사람처럼 글쓰기 (한국어)\" 스킬을 더 분명한 규칙으로 다시 썼고, 과하게 고치지 않습니다.",
          libraries: "라이브러리를 최신으로 올리고 취약점을 고쳤습니다.",
        },
      },
      fixed: {
        heading: "고친 점",
        items: {
          tags: "태그 생성이 본문이나 그사이 입력한 글을 덮어쓰지 않습니다.",
          indexFile: "색인 파일을 읽지 못해도 빈 색인으로 덮어쓰지 않습니다. 백업에서 읽고, 저장에 실패하면 알립니다.",
          stop: "답을 멈춰도 오류가 뜨지 않고, 받던 답이 남습니다.",
          regenerate: "재생성도 첨부한 노트와 열린 노트를 함께 보냅니다.",
          errors: "OpenAI 시간 초과와 해석하지 못한 AI 응답을 알기 쉬운 오류로 알리고, Gemini는 성공할 수 없는 요청을 다시 보내지 않습니다.",
          openaiCompat: "OpenAI 호환 서버(vLLM, LM Studio, OpenRouter 등)에서 모델을 고르거나 직접 입력할 수 있습니다.",
          reindex: "이름을 바꾸거나 고친 노트는 바뀌지 않은 부분을 다시 쓰고, 일부만 실패한 노트는 다음 색인에서 다시 합니다.",
          sync: "다른 기기에서 바꾼 설정을 다시 읽고, 키체인에서 바꾼 키를 바로 씁니다.",
          scheduler: "스케줄러가 빈 색인으로 위키 목록을 덮어쓰지 않고, 바뀐 것이 있을 때만 기록합니다.",
          chatSave: "대화 저장을 끄면 세션도 저장하지 않습니다. 다시 연 대화는 덮어써 저장하고, 실패한 질문도 남깁니다.",
          mcpText: "MCP 결과의 한글 같은 여러 바이트 글자가 깨지지 않고, 아주 긴 결과는 잘라서 넣습니다.",
          editNote: "노트 편집에서 바뀐 것이 없으면 성공으로 보고하지 않습니다.",
          synthPath: "주제에 /가 있어도 종합 노트를 위키 폴더 바로 아래에 만듭니다.",
          keyImport: "예전 키 가져오기는 설정 저장이 끝난 뒤에 완료로 표시합니다.",
        },
      },
      security: {
        heading: "보안",
        items: {
          images: "모델 답변의 외부 이미지와 자원을 불러오지 않아, 노트 내용이 이미지 주소로 새어 나가지 않습니다. 다른 플러그인이 실행하는 코드 블록은 일반 코드로 보입니다.",
          geminiKey: "Gemini API 키를 URL이 아니라 요청 헤더로 보냅니다.",
          baseUrl: "base URL은 입력을 마쳤을 때만 검사하고 저장해, 입력 중인 주소로 API 키가 나가지 않습니다.",
        },
      },
    },
    changelog: "전체 변경 내역",
    ok: "확인",
    sponsor: "Agent LLMs가 도움이 되었다면 개발을 후원해 주세요.",
  },
  ja: {
    title: "Agent LLMs 1.1.0 アップデートのお知らせ",
    intro: "1.1.0は、P.A.R.Aでの整理を作り直したアップデートです。実行のたびにフォルダーとノートの置き場所を提案し、P.A.R.Aのフォルダーがなければ作成します。その下に、1.0.6、1.0.5、1.0.2、1.0.1の変更点と、AIチャットとLLM Wiki(ナレッジベース)に集中するための大型アップデート1.0.0の変更点をすべてまとめました。単独で公開しなかった1.0.3と1.0.4の変更は1.0.5に含まれています。",
    latest: {
      heading: "1.1.0の変更点",
      sections: {
        para: {
          heading: "P.A.R.Aで整理",
          items: {
            run: "設定 → ボルト管理 → P.A.R.A で整理は、実行のたびに移動を提案するようになりました。対象は、P.A.R.Aの外にある最上位フォルダー、場所が合っていないように見えるノート、まだ置き場所のないノート(ボルトのルート、新規ノートのフォルダー、Projects・Areas・Resourcesのフォルダー直下)です。ボルトのルートにあるノートだけを分類していた以前の設定に代わるものです。",
            misplaced: "インデックス上で最も近いノートの多くが別の1つのサブフォルダーにあると、場所が合っていないように見えるノートとみなします。ボルトのインデックスが必要で、インデックスのベクトルがないノートはスキップします。",
            roots: "P.A.R.Aのフォルダーは名前で探すため、Projects、1 - Projects、03 자료のどれも認識します。ないフォルダーは、適用時に01. Projects、02. Areas、03. Resources、04. Archivesとして作成します。同じ分類に当たる最上位フォルダーが2つあるときは実行せず、そのフォルダーを表示します。",
            protect: "プラグインが使うフォルダーとファイルは移動しません。このプラグインのフォルダー、Obsidianのテンプレート・デイリーノート・ユニークノート・添付ファイルの設定で指定したフォルダーとファイル、インストール済みのすべてのプラグインの設定に書かれたフォルダーとファイル、プラグイン名と同じ名前の最上位フォルダーです。Archivesへは何も移動しないので、アーカイブするものはご自身で選んでください。",
            review: "確認画面はフォルダーとノートを分けて表示し、提案ごとにAIが挙げた理由を表示します。チェックボックスはすべて未チェックで、実行中は中止できます。提案が1つもないときは、見出しでその理由を知らせます。たとえば、AIの呼び出しが続けて失敗して止まったことを知らせます。",
            undo: "最後のAI変更を元に戻すコマンドで、P.A.R.Aの移動を元に戻せます。フォルダーごとの移動も、大きさに関係なく元に戻せます。移動中に1件が失敗しても残りは移動し、移動できなかった件数を通知に表示します。大文字と小文字だけが違う名前も、すでにある名前とみなします。",
            ai: "AIには、ノートのパス、タイトル、本文の先頭1,500文字、候補フォルダーのパスとその中の近いノートのタイトル(最大5件)、フォルダーを判断するときはフォルダー名と最近のノートのタイトル(最大10件)を送ります。AIの呼び出しは1回の実行につき200回までです。",
          },
        },
      },
    },
    v106: {
      heading: "1.0.6の変更点",
      sections: {
        secondBrain: {
          heading: "Second Brain",
          items: {
            progress: "Second Brainのツールを実行するコマンド(トピックを統合、主張に反論、2つのトピックを接続など)は、実行中に進行状況の通知を表示し、終わると閉じます。実行中に同じコマンドをもう一度呼んでも重ねて実行せず、すでに実行中であると知らせます。",
            gapReport: "知識ギャップレポートを更新するコマンドは、ギャップが見つかるとレポートを書き込んだあとすぐに開きます。",
            tools: "Second Brainがオフのときは、その8つのツールをチャットのモデルに送りません。ツールの説明がリクエストごとに約1,000トークンを占めていました。",
          },
        },
        fixed: {
          heading: "修正点",
          items: {
            export: "会話をボルトにエクスポートすると、回答末尾の上限・途中切れ・エラーの案内が抜けていました。会話を開き直したときと同じように、回答ごとに案内を書き込みます。",
            ollamaNotice: "Ollamaのコンテキストが4Kや8Kのように小さすぎると、コンテキストの警告と一緒に「ツールの結果が大きくなりすぎた」という案内が表示され、的外れな対処を示していました。今はコンテキストの警告だけを表示し、会話を開き直したりエクスポートしたりしても残ります。",
            ollamaStop: "回答を停止すると、検出したOllamaのコンテキスト長が消え、次の回答までコンテキスト使用量のリングが128Kを基準に表示されていました。以前に読み取った長さをそのまま保ちます。",
          },
        },
      },
    },
    v105: {
      heading: "1.0.5の変更点",
      sections: {
        reading: {
          heading: "複数のノートとPDFの読み込み",
          items: {
            readNotes: "新しいread_notesツールが、ノートを1回で50件まで読みます。1か月分の日報を要約しても、ツール呼び出しの上限(10ラウンド)に達しません。ノートごとに番号とパスが付き、読めなかったノートは最初に記します。",
            summary: "フォルダ・プロジェクト・期間ごとの要約・比較・振り返りを頼むと、対象のノートをすべて探し、read_notesで読みます。1回に収まらなければ分けて読みます。",
            period: "期間についての質問は、ファイルの更新日時ではなく、ノートに記された日付(ファイル名やフロントマターの日付)で探します。過去の日報を後でまとめて編集しても、すべてがその日のノートとして扱われることはありません。",
            pdf: "read_noteとread_notesが、ボルト内のPDFをテキストとして読みます。4バックエンドすべてで使え、ページごとに[p. N]の印が付きます。read_noteは3-10のように一部のページだけを読むこともできます。以前は韓国語・漢字・かなを読めなかったPDFも読みます。スキャンしたページのように文字のないページは飛ばして読み込みの上限を使わず、文字がまったくないPDFは読めないと知らせます。画像・録音・動画・圧縮ファイルも文字化けしたテキストとして読みません。",
            limits: "1回に読む量は、選んだモデルのコンテキストの大きさに合わせます。1Mトークンのモデルならノート1つで約20万文字、1回で約40万文字まで読み、128Kトークンのモデルなら約2万3千文字と約4万6千文字です。テキストの添付は、以前はファイルごとに先頭8,000文字しか送っていませんでした。",
            longNote: "これより長いノートは先頭部分だけを送り、どこで切れたかを知らせます。read_noteがその位置から(offset)続きを読むか、見出し1つだけを読みます。長いセクションやPDFのページも同じ方法で続きを読みます。",
            memory: "1回の回答でツールを10回以上使っても、次のターンのモデルはどのノートを求め、何を受け取ったかを確認できます。会話の記録に、回答ごとにツール呼び出しを50件まで結果の抜粋と一緒に残します。余地がなくて切り詰めた結果は切り詰めたと記し、余地がなくて実行しなかった呼び出しは使ったツールに数えません。",
          },
        },
        models: {
          heading: "モデルの上限",
          items: {
            maxTokens: "設定の最大トークン項目をなくしました。回答はモデルが出せる長さまで続きます(Claude 5系・GPT-6系は128Kトークン)。OpenAI互換サーバー(Base URL)はサーバーの既定の長さに従います。",
            ollama: "Ollamaでは、回答のたびにモデルをどのコンテキスト長で読み込んだかを尋ね(既定はGPUメモリに応じて4K・32K・256K)、会話・ノートの読み込み・回答の長さをそれに合わせます。そのコンテキストに指示とツールの説明さえ収まらない場合は、64K以上に上げる方法を回答の上に表示します。",
            window: "Claude 5系(Opus・Sonnet・Haiku 5.5、Fable 5.2)のコンテキストを1Mトークン、GPT-6系を1.05Mトークンとして扱います。以前のように200K・128Kで長い会話を早めに切り詰めることはありません。",
            tokens: "トークンを文字の種類に応じて数えます。韓国語・漢字・かなは1文字1トークン、英語は2.5文字で1トークンです。以前は日本語や韓国語の会話を実際の半分ほどかそれ以下に見積もっていたため、リクエストがコンテキストを超えることがありました。",
            history: "長い会話では古いメッセージを減らし、read_notes 1回分を読む余地を残します。長い会話の終わりでノートを読んでも、すぐにコンテキストの上限に達しません。",
          },
        },
        fixed: {
          heading: "修正点",
          items: {
            contextOverflow: "複数のノートを読んで1回の回答のツール結果がコンテキストより大きくなると、リクエスト全体が拒否され、読んだ内容まで失われる問題を修正しました。今後は、はみ出す結果を切り詰めて残りの呼び出しを飛ばし、読んだ内容で回答して、回答の下に案内を表示します。",
            errorAfterTools: "ツールを使った後の呼び出しがサーバーエラーなどで失敗すると、その回答が保存されず、次のターンのモデルはどのノートを読んだかを知りませんでした。今後はエラーを表示しつつ、そこまでに受け取った文章とツールの記録を残し、途中で切れた回答の文章も残します。上限の後の最後の回答が失敗すると、上限の案内と一緒にそのエラーも表示します。",
            attachments: "PDFや画像を添付すると、それまでの会話がすべて消える問題を修正しました。添付のバイト数を文字数として数えていたため、200KBのPDF1つを83万トークンと見なしていました。",
            toolFailures: "1回の応答で複数のノートを読む途中でツールが3回続けて失敗すると(存在しないパスなど)、残りの呼び出しを捨てて回答せずに止まる問題を修正しました。今後は、その応答で呼び出したツールまでは実行し、見つかった内容でもう一度回答して、回答の下に案内を表示します。",
            truncated: "回答がモデルの出力上限に達するか、Bedrockがコンテキストの上限で止めて途中で切れると、そう知らせます。ツールの上限の後の最後の回答が切れたときも、「見つかった内容で回答した」とは表示しません。",
            dateRange: "フロントマターの範囲条件(>、>=、<、<=)がYYYY-MM-DDの日付どうしも比較するため、date >= 2026-12-01のような条件が使えます。値が数値でも日付でもなければ、黙って0件を返さず、問題として知らせます。",
            codeComment: "コードブロック内の#コメント行と同じ名前の見出しがあると、検索結果がコメント行をその見出しの本文として引用する問題を修正しました。",
            listFiles: "list_filesが名前ではなくボルトのパスを返すため、モデルがread_noteに渡すパスを推測しなくなりました。",
            newChat: "回答を受け取っている途中で新しい会話を始めたり過去の会話を開いたりすると、その回答が別の会話の記録に入る問題を修正しました。今後は回答を止め、別の会話には混ぜません。",
            stop: "read_notesやPDFを読んでいる途中で停止を押しても、最後まで読む問題を修正しました。今後は次のノートやページを読む前に止まります。",
            notices: "会話を開き直すと上限やエラーの案内が消え、途中で切れた回答や失敗した回答が完成した回答のように見えていました。1.0.5以降に保存した回答は、案内を再び表示します。",
            dateList: "フロントマターの日付リストで、ある日付が開始を、別の日付が終了を満たすと範囲に合うと見なしていました。今後は1つの日付が範囲全体に入る必要があり、2026-02-30のような存在しない日付は問題として知らせます。",
            estimates: "ボルトのインデックス作成前に表示する見積もりが韓国語・漢字・かなのノートのトークンを4割ほどに少なく数え、使用量リングは添付したPDFを実際に送る量の5倍ほど多く数えていました。今後はどちらもチャットと同じ基準で数えます。",
          },
        },
      },
    },
    v102: {
      heading: "1.0.2の変更点",
      sections: {
        rag: {
          heading: "チャットのボルト検索(RAG)の強化",
          items: {
            routing: "概念の説明、コードの作成、日常的な質問などの一般的な質問には、ボルトを検索せずにそのまま回答します。ノートが役立ちそうなときは、回答の最後にボルトを探すかどうかを一行で尋ねます。",
            vaultQuestions: "自分の記録・決定・人・プロジェクトについて尋ねたり、ノートやボルトに触れたりすると、ボルトを検索します。検索させたいときは、質問に「ノートから」「ボルトから」を入れてください。ボルトの内容と一般知識を混ぜて回答するときは、どの部分がどこから来たかを明示します。",
            excerpt: "検索結果で一致した部分を、500文字ではなく最大2,000文字まで示します。一致した部分を含む節がこの長さに収まれば節全体を示すため、ノートを開き直さずに回答できる場面が増えました。",
            budget: "結果が10件を超えると、1回の検索結果が大きくなりすぎないよう、結果ごとに示す長さを短くします(最短500文字)。",
            section: "検索結果だけでは足りないときにだけノートを読むよう、AIに指示しています。結果に表示された見出しを渡したときは、その節だけを読みます。長いノートを丸ごと読んでツール呼び出しの上限を使い切ることが減りました。",
          },
        },
        fixed: {
          heading: "修正点",
          items: {
            roundLimit: "ノートを添付せずに長い調査を頼み、ツール呼び出しが10ラウンドに達すると、回答なしで止まっていた問題を修正しました。今はそこまでに見つかった内容でもう一度回答し、回答の下に上限に達したことを表示します。それでも回答を終えられないときは、続けるにはもう一度依頼するよう案内します。",
            headingLine: "検索語が見出しの行にあるとき、検索結果が前の節の見出しや途中で切れた見出し名を示していた問題を修正しました。今はその見出しを示します。",
            codeComment: "コードブロック内の`#`コメント(シェルやPythonのコメントなど)を見出しとして示さなくなりました。",
            codeStyler: "組み込みのシステムプロンプトに残っていたCode Stylerプラグインへの言及を削除しました。おすすめプラグインの案内は1.0.0で削除済みです。",
          },
        },
      },
    },
    previous: {
      heading: "1.0.1で追加したもの",
      items: {
        guide: "設定 → Second Brainの一番上に、LLM Wikiを作る手順と詳しい使い方を開くボタンを追加しました。READMEとSecond Brainのドキュメントにも「クイックスタート」を追加しました。",
      },
    },
    majorHeading: "1.0.0 大型アップデート",
    sections: {
      removed: {
        heading: "削除した機能",
        items: {
          todo: "To-Doノート、日次の振り返り、To-Doアーカイブの整理と、おすすめプラグインの案内(Code Styler、Tasks)を削除しました。",
          unused: "使われていなかった設定とコードを削除しました。",
        },
        note: "AIチャットとLLM Wikiに集中するために削除しました。ボルトにあるTo-Doノートはそのまま残っています。削除したものはありません。",
      },
      added: {
        heading: "新機能",
        items: {
          wikiLinks: "Wikiノートごとに意味の近いノートへのリンクを提案するコマンドを追加しました。承認したリンクだけを書き込み、すべて選択もできます。",
          catchUp: "アプリを起動すると、閉じている間に変わったノートだけをインデックスします。100件を超えるときは通知だけします。",
          pauseIndex: "ボルトのインデックスをノートの区切りで止められ、再開すると残りのノートから続けます。",
          estimate: "100件以上のノートをインデックスする前に、ノート数・リクエスト数・トークン数の見積もりを表示して確認します。",
          diff: "ツール実行の確認画面で、変更内容を行ごとにプレビューできます。",
          cancelTools: "停止ボタンで実行中のツールとMCP呼び出しも止まり、開いている承認画面も閉じます。",
          memory: "モデルが前のターンで使ったツールと結果、添付ファイルのパスを次のターンでも覚えています。開き直した会話でも同じです。",
          historySearch: "会話履歴の検索が、タイトルと最初の質問だけでなく会話全体を対象にします。",
        },
      },
      changed: {
        heading: "変更点",
        items: {
          para: "P.A.R.A整理はボルト直下のノートだけ移動先を提案し、承認したものだけを移動します。移動は元に戻せ、空のフォルダは削除しません。",
          bedrockAuth: "Bedrock認証はタブ(SSO / Roles AnywhereまたはAPIキー)で選び、選んだ方式だけで認証します。プロファイルが失敗してもAPIキーに切り替えません。モバイルではAPIキーだけを表示します。",
          chatModels: "チャットモデルの一覧に、GPT 6以降のすべてのバージョンとClaude各系列の最新モデルを表示します。新規インストールではGPT-6 Lunaが既定で、選択済みのモデルはそのまま残ります。",
          gemini: "Gemini 4と新しい3.xモデルを一覧に表示し、Gemini 4 Neonを新しい既定モデルにしました。推論の強さはモデルが対応する値だけを表示します。",
          embedding: "提供が終了したtext-embedding-004はgemini-embedding-2に自動で切り替え、再インデックスを案内します。",
          confirm: "ノートを変更するツールとMCPツールは、既定で実行前に確認します。既存のユーザーにも適用され、設定でオフにできます。",
          undo: "AIの変更を元に戻すとき、リンクと開いているタブを保ちます。競合した記録は飛ばして、それより前の記録を元に戻せます。",
          linkSpeed: "リンク提案が大きなボルトでも画面を止めません。進行状況を表示し、キャンセルもできます。",
          indexFile: "インデックスファイルを約4分の1のサイズに圧縮して保存し、バックアップを残し、インデックス中も途中保存します。",
          contextLimit: "会話の切り詰めと使用量の表示が、モデルごとのコンテキスト上限を使います。",
          searchSpeed: "検索が速くなりました。",
          wikiFiles: "Wikiの一覧・記録・Knowledge Gapsファイルはインデックスせず、回答の根拠として引用しません。",
          language: "レポート、通知、検索結果など、韓国語だけで表示されていた文言が、設定した言語(英語・韓国語・日本語)で表示されます。",
          humanize: "韓国語の文章を自然にするスキルを、より明確なルールで書き直しました。直しすぎることもありません。",
          libraries: "ライブラリを更新し、脆弱性を修正しました。",
        },
      },
      fixed: {
        heading: "修正点",
        items: {
          tags: "タグ生成が本文や待っている間に入力した文章を上書きしなくなりました。",
          indexFile: "インデックスファイルを読み込めなくても、空のインデックスで上書きしません。バックアップから読み込み、保存に失敗すると通知します。",
          stop: "応答を止めてもエラーが出ず、受信中の回答が残ります。",
          regenerate: "再生成でも、添付したノートと開いているノートを一緒に送ります。",
          errors: "OpenAIのタイムアウトや解釈できないAIの応答を、わかりやすいエラーで知らせます。Geminiは成功しないリクエストを再送しません。",
          openaiCompat: "OpenAI互換サーバー(vLLM、LM Studio、OpenRouterなど)でモデルを選ぶか、直接入力できます。",
          reindex: "名前を変えたり編集したりしたノートは変わっていない部分を再利用し、一部だけ失敗したノートは次のインデックスでやり直します。",
          sync: "ほかのデバイスで変えた設定を読み直し、キーチェーンで変えたキーをすぐに使います。",
          scheduler: "スケジューラーが空のインデックスでWikiの一覧を上書きせず、変更があるときだけ記録します。",
          chatSave: "会話の保存をオフにするとセッションも保存しません。開き直した会話は上書き保存し、失敗した質問も残します。",
          mcpText: "MCPの結果に含まれる日本語や韓国語などのマルチバイト文字が文字化けせず、とても長い結果は切り詰めます。",
          editNote: "ノートの編集で何も変わらなかったときは、成功として報告しません。",
          synthPath: "トピック名に/が含まれていても、統合ノートをWikiフォルダの直下に作成します。",
          keyImport: "以前のキーの取り込みは、設定の保存が終わってから完了と表示します。",
        },
      },
      security: {
        heading: "セキュリティ",
        items: {
          images: "モデルの回答にある外部画像やリソースを読み込まないため、ノートの内容が画像のURLから外に漏れません。ほかのプラグインが実行するコードブロックは通常のコードとして表示します。",
          geminiKey: "Gemini APIキーをURLではなくリクエストヘッダーで送ります。",
          baseUrl: "ベースURLは入力を終えたときだけ確認して保存するため、入力途中のアドレスにAPIキーが送られません。",
        },
      },
    },
    changelog: "すべての変更履歴",
    ok: "OK",
    sponsor: "Agent LLMsがお役に立ったら、開発へのご支援をご検討ください。",
  },
};

export type UpdateNoticeLabels = typeof UPDATE_NOTICE_I18N.en;

export function updateNoticeI18n(locale: Locale | undefined): UpdateNoticeLabels {
  return UPDATE_NOTICE_I18N[locale ?? "en"] ?? UPDATE_NOTICE_I18N.en;
}
