# iPad release audit · December 27

Baseline checked at a848851 on claude/determined-maxwell-bofife. Production health reported the same revision with the primary plan capped. SideStore still offered build 94. The branch contains the four earlier patches. No new handover patches were present. PR 1 is an older first-run proposal. Keep its worktree separate. No customer data belongs in fixtures.

## Ordered work

| Priority and problem | Present evidence | Target and acceptance | Impact, effort, dependencies and rollback |
|---|---|---|---|
| P0 · Return sends a paste, Shift-Return can submit | Talk.swift Dock.field sends from a newline suffix. Only Command-Return gets a dedicated command. | A focused UIKit editor handles the key event. Paste, composition and restoration never submit. K01–K08, K11–K12. | High, medium. Shared Dock and UIKit on iOS 18. Revert the editor bridge independently. |
| P0 · A lost acknowledgement can lose or duplicate work | Stage.drafts is memory only. Brain uses a single POST with a reference. Hand.give can fall through during upload and clear content in local mode. Agent say lacks the main request reference. | Preserve draft and identity. Hold uncertain work for review. No automatic resend. K09–K11, U03. | High, large. Existing queue, account identity and app storage. Keep old clients compatible and ignore new optional records on rollback. |
| P0 · Questions take over the conversation | Question.all concatenates sources. Pick dismisses before delivery. Talk scrolls unconditionally. | One expanded card, stable IDs, recoverable failed replies, jump to pending items and reject stale approvals. Q01–Q04. | High, medium. Existing feed, confirm and agent paths. Keep original server authority and fallback to earlier presentation. |
| P1 · Unclear state in small windows | Baseline screenshots from run 52135862928 show a constrained 380×480 window and clipped labels at accessibility sizes. Hardware screenshot and view hierarchy unavailable. | Keep send and stop usable. Verify Day, Dusk, landscape, narrow and large text. U01–U02. Never alter system resize chrome. | High, medium. Depends on P0. Restore prior insets if necessary. |
| P1 · Verify a first useful task | Chat has local and server routing, file sharing and screen status. Real sign-in and microphone behavior are unverified. | Test a selected page, a stopped screen broadcast, local-only failure recovery and voice-to-keyboard switching. S01–S02. | High, medium. Needs authorized hardware tests. Disable individual paths on regression. |
| P2 · Keep delegated work accountable | Board, agent queue, GitHub, automations, mail drafts, Tact and hosted sites exist. Two confirmed test pages were removed. The current test publisher prefixes test names. | Test project ambiguity, provenance, receipts, stop and reconnect, approved scheduled work, drafts without sending and corrections to stale context. | High, large. Requires isolated accounts and fixtures. Keep manual paths and disable new triggers on rollback. |
| P3 · Improve model quality without losing accuracy | Two trials gained writing points and failed action checks. T3 Code review identifies optional handoff patterns. | Keep published hashes, test isolated writing adapters, compare provider limits, measure cold/warm timing, memory and battery on real devices. | Medium, large. Requires independent benchmarks. Pin prior models and keep local-only mode. |

The source-level bug is reproducible from the suffix condition with any trailing newline. That does not establish which symptom the owner saw. No screenshot was attached to this revision of the brief. Code changes, simulator checks and physical-device checks must be reported separately.

## Candidate evidence

The first column describes source behavior or a reproduced failure on a848851. The next columns identify the new checks and their boundaries. ComposerTests hosts the shared Dock at 348 points inside a simulator window. Calling its UITextView methods exercises UIKit and the real binding. It cannot prove physical key dispatch. The API tests use temporary databases. No private inbox, files or device screenshots are used.

| Case | Before | Candidate and executable evidence | Remaining check |
|---|---|---|---|
| K01 | Submit depended on the last character | NativeEditorSelectionAndRepeat counts the send. RealDockNeverSendsFromTextChanges checks clearing. core-jobs.test.ts checks one task across transports and restart. | Send on hardware and inspect server history |
| K02 | Shift could submit | NativeEditorSelectionAndRepeat inserts one newline, then second line | Magic Keyboard |
| K03 | Suffix test ignored middle selections | Same test verifies ab, newline, xy and offset 3 | Selection with trackpad |
| K04 | An empty edit could invoke send | EventIntent rejects whitespace and accepts an attached item | Empty Return with a selected file |
| K05 | Pasted final newline submitted | RealDockNeverSendsFromTextChanges injects a trailing newline via the real delegate with no sends | Paste via menu and shortcut |
| K06 | Drafts were memory only | AccountScopedRecovery reloads exact words. Caret is retained during navigation in memory and falls back to the end after relaunch. | Rotation and force quit |
| K07 | Text changes shared the submit path | EventIntent leaves marked text and modifiers to the system. AccountScopedRecovery checks emoji boundaries. | Real IME, dictation, autocorrect |
| K08 | Separate paths for Command and suffix | NativeEditorSelectionAndRepeat suppresses repeat and tests Command. Dock guards concurrent taps. live.test.ts reproduces two owner messages before and one after concurrent sends. | Key repeat combined with a tap |
| K09 | Agent draft could disappear, unknown delivery was ambiguous | Two restart tests verify file, text, original reference and account isolation. GET deliveries never starts work. No automatic replay. Explicit restore creates an editable draft. | Interrupt upload, expire auth, reconnect and verify |
| K10 | A second tap could fall through while loading | EventIntent disables submit while preparing. FileReceipt checks attachment-only storage. | Large file and limited storage |
| K11 | Room drafts lived only in Stage | AccountScopedRecovery separates main, group and agent. Existing room identity and safe area insets retained. | Split View and Stage Manager switches |
| K12 | Only Command was a key command | EventIntent leaves alternate shortcuts alone. Only an editing first responder handles hardware Return. | Search, popovers, approval and IME |
| Q01 | Lists could duplicate cards | IdentitySurvivesReconnect preserves distinct IDs with the same words. QuestionInbox offers one expanded item. | Reconnect with multiple devices |
| Q02 | Premature dismissal | FailedPickStaysOpenAndRetryKeepsTheOriginalReference exercises timeout, duplicate tap, retry and dismissal. | Airplane mode with a waiting agent |
| Q03 | New questions forced a jump | ChatPosition tracks distance to the end and presents a pending button while reading. | Live stream with VoiceOver and pointer |
| Q04 | Truthy values or stale options could be accepted | live.test.ts checks strict boolean, expired, replay, changed option, wrong ID and second-device reply. | Cross-device visual refresh |
| U01 | Constrained narrow layouts | Existing approval height test plus hosted Dock and screenshot matrix | Floating keyboard, large type and resize |
| U02 | Lower corner symptom unconfirmed | Kept system chrome and speech recovery. Native editor measures available width and caps scrolling height. | Original screenshot, insets and device hierarchy needed for diagnosis |
| U03 | No durable typed draft schema | AddingDraftStoragePreservesDisposableProfile reopens a chat and draft and checks original bytes for settings, an agent and a model sentinel. The sentinel is not a working model. No bundle, signing, model or extension identity change intended. | Full in-place upgrade and restore on signed device |
| S01 | A question with no stream could reach ordinary chat | BasicFlowTests checks explicit screen questions, no-frame guidance and an empty OCR result | Start Broadcast permission and capture on iPad |
| S02 | Heartbeat made a 90-second frame look fresh | FreeTests rejects stale and future captures. LiveCall displays the file time. Session changes invalidate paused and covered reads. | ReplayKit pause, close and reopen eyes, end and switch apps |

### Recovery and rollback

Draft words and pending outgoing copies live in protected Application Support under an account-specific directory excluded from backup. Local screen captures never go in a recovery copy. Uploaded files can already be on the private shelf if the subsequent message fails. A receipt confirms intake only. Check the conversation and actual effects before deliberately starting a new request. Mode changes need review before sending. Attachments selected but never submitted are in memory. Old clients can ignore the new files and optional API fields. A prior server cannot check the new receipts or bind choice tokens, so roll back the client first, keep the server protections and avoid replaying ambiguous requests. Retain the prior IPA separately. Build 94 is the prior release for client rollback.

Measure time from cold launch to interactive editor, keystroke to visible change, submission to first progress and usable response, peak memory, interruptions and successful tasks with the same inputs and model before and after on the same device. Use the fictional order.csv fixture, a selected reformat, an offline submit and one agent decision. No hardware performance or crash rate inferred from CI duration.


## Build 97 · release evidence

[Run 52176014589](https://github.com/Clujkeebs/Wingman-AI/actions/runs/52176014589) built 354f9bd on the default branch. The device build, simulator build, [261 simulator tests](https://github.com/Clujkeebs/Wingman-AI/actions/runs/52176014589/job/161349134435) and nine screenshot jobs passed. The separate provisioned signing job is conditional. SideStore signs on installation. Build 96 was held after the saved selection split a Unicode character. Both endpoints now need whole character boundaries.

The same fictional questions in the iPad simulator on build 95 (left) and 97 (right). Three expanded cards became one with a count and selector. The lower-right arc is visible in both samples, separate from the input. These images cannot identify the original Stage Manager issue.

![Before and after showing the same three pending items in the iPad simulator](ipad-97.png)

Reviewed representative screens from the two phone, two portrait iPad, two landscape, two narrow and one large-text sets. Some labels shorten at large text sizes in a narrow window. Check VoiceOver, actual keyboard dispatch, IME, pointer selection, attachments, a network cut during submit, the window corner during resize, mic interruptions, re-signing and ReplayKit on hardware. In-place install over the previous app using the same account and keep the extensions. Do not uninstall to troubleshoot an update.

Candidate 0.4.97 requires iOS 18.0 or newer. The 9,305,548-byte IPA has SHA-256 `5f5315002484dd094e9582ccf804de38682d6ab328a8803795ad65b1c5b5e990`. ZIP integrity passed. The embedded local runtime matched the checkout. The signed entitlements, bundle IDs, extension points and app group for the main app, broadcast, keyboard and widgets matched 94. No model weights changed.

The companion server change 7a24a3a passed type checking, 858 tests with 16 skips and 314/314 gate cases. GitHub fixtures exercised the device status endpoint and project resolution with ambiguous and paginated results. A real device login still needs verification.
