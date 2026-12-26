# Calls and meetings

Open **Settings → Calls and meetings**. The app can talk with you while open. A phone number and a meeting participant are separate, optional services for the owner of a paired server. Both providers can charge for use. Nothing calls out or joins automatically.

## Call Wingman or a teammate

Tap **Call** above the message field in a chat, or choose **Call Wingman** or a teammate under **Calls and meetings**. Confirm the name before you start. **Shift–Command–B** starts the same confirmation for Wingman. Allow the microphone and speech recognition. People nearby can be heard while the mic is on. Use the mic button to mute. Tap the call name to collapse the panel or drag it to another corner.

Use **Switch** to change agents or choose a voice. Teammates need the paired server. Switching agents leaves submitted tasks running. The call stays in Wingman as you switch pages. During a call, iPadOS can show Picture in Picture over another app. Check **Settings → General → Picture in Picture** if the window does not appear. Returning to Wingman keeps the call in the app. Leaving Wingman on its own never starts a call.

- To share, tap **Share screen** and confirm **Start Broadcast** in the iPadOS sheet. Keep the Wingman screen extension when signing with SideStore. The panel distinguishes a running broadcast from receipt of a frame. Tap **Sharing · check screen** for a new check. The check runs locally.
- Open the other app and ask “What should I tap next?” The extension keeps one recent frame while sharing. With server answers enabled, a screen question can send a frame to your server and its AI. ChatGPT needs its separate screen permission. Private mode uses on-device text recognition. Recognized sensitive screens get local guidance. Detection can miss things, so keep secrets off screen. Some apps hide content during recording.
- Sharing lets Wingman see what is visible now. Switching back to Wingman changes that view. Use Split View or ask by voice over the other app. A screenshot cannot authorize actions or give Wingman the ability to tap other apps. Use a separate command for actions available through connected services. Review and sign any transaction yourself.
- Tap **Close eyes** or say “close your eyes” to block new screen and camera input while you talk. Already submitted images cannot be recalled. Say “open your eyes” to allow an active broadcast again. The camera stays off until you reopen it.
- **Stop sharing** cuts off Wingman’s access. **End** or “hang up” ends the call and closes the floating window. Tap the red iPadOS indicator to stop any remaining broadcast. Ending a call leaves already submitted work alone. Use **Stop** for a request or **Stop everything** for all work.
- If the selected voice cannot play, the answer stays on screen. Private answers require an installed device voice for audio. Pick one in **Settings → Voice**. Wake listening outside calls has a separate switch and defaults to off.

## Talk from the app

Choose a conversational model such as Qwen in **Your AIs** and tap **Use here**, or connect a server with a provider for private answers. Winglet is for short commands. In the app, if you select ChatGPT as the default assistant, online voice turns use that sign-in. Otherwise they use the server’s private brief provider. A Twilio call only uses the separate brief provider and never inherits your ChatGPT sign-in.

Tap **Talk to Wingman**, allow microphone and on-device speech recognition, and wait for **Listening**. Speech becomes text on the device. Your selected model receives the text with up to four recent turns. Replies use the selected voice when available. The call has no tools or access to your chat history. Say “hang up” or tap **End call**. Leaving the page or putting Wingman in the background ends the session.

## Dial a number

Enter a number in **Calls and meetings** and confirm the system prompt. An iPad may need a paired iPhone with Calls on Other Devices enabled. The agent does not join a regular phone call.

## Receive a call from your phone

Use a dedicated Twilio voice number and a trusted HTTPS server with a private answer provider. Set these environment variables in the server's secret settings. Never put real values in the repository or chat.

| Variable | Value |
| --- | --- |
| WINGMAN_PHONE_NUMBER | Twilio number with + and country code |
| WINGMAN_PHONE_OWNER | Your caller number in the same format |
| WINGMAN_PHONE_PIN | A unique random 6 to 12 digit PIN |
| WINGMAN_PHONE_TOKEN | The Twilio account Auth Token used to verify signatures |
| WINGMAN_PHONE_URL | Exact public URL such as https://example.org/voice/incoming |

Restart the server. In the Twilio number settings, set the incoming call webhook to that exact URL using HTTP POST. Use one server instance for the call. Disable logging of request bodies and protect the provider's logs. Twilio processes audio and keypad digits. The configured AI receives speech text and recent conversation. Check each provider's retention settings. Wingman checks the signature, both numbers and the PIN. The session expires after ten minutes or eleven questions. Silence can end a turn or the call. Remove the webhook and credentials to disable it.

## Send a meeting participant

Create a Recall.ai workspace in the US East 1 region. Set WINGMAN_RECALL_KEY in your server's secret settings and restart. With the host's permission, paste an HTTPS Google Meet, Zoom or Microsoft Teams invite and review it. Confirm to send the link to Recall. Admit the visible Wingman participant if needed. It requests no recording or transcript and cannot hear or summarize the meeting. You can review and send a message to everyone if the meeting allows chat.

Use **Leave meeting** to disconnect. Closing the app does not remove the participant. Wingman saves the provider's participant ID so you can return and leave after a restart. If the status is uncertain, check the provider dashboard before trying again. A lost response can mean a participant joined even if no ID reached Wingman. End any extra sessions in Recall. Remove the key after all meetings have ended to disable the service.
