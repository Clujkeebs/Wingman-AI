# Calls and meetings

Open **Settings → Calls and meetings**. The app can talk with you while open. A phone number and a meeting participant are separate, optional services for the owner of a paired server. Both providers can charge for use. Nothing calls out or joins automatically.

## Talk from the app

Choose a conversational model such as Qwen in **Your AIs** and tap **Use here**, or connect a server with a provider for private answers. Winglet is for short commands. In the app, if you select ChatGPT as the default assistant, online voice turns use that sign-in. Otherwise they use the server’s private brief provider. A Twilio call only uses the separate brief provider and never inherits your ChatGPT sign-in.

Tap **Talk to Wingman**, allow microphone and on-device speech recognition, and wait for **Listening**. Speech becomes text on the device. Your selected model receives the text with up to four recent turns. The device reads answers aloud. The call has no tools or access to your chat history. Say “hang up” or tap **End call**. Leaving the page or putting Wingman in the background ends the session.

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
