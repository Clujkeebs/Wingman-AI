# Automations

Open **My things → Automations**. Pick a template, start empty or describe the job. Try “Every Monday at 9, remind me to plan the week.” Check the time, steps and permissions, then choose **Test it**. The test uses samples and makes no changes. Save and switch on when ready.

For a first manual automation choose **Only when I start it**, add **Tell me**, enter “Ready for the week” and save. Choose **Run now** and open the run to see the result. A mail step makes a draft by default. Sending asks you first.

Webhooks have a private address. Use a signed webhook when the sender supports it. Renew the address if it leaks. Keep API keys in Logins for the exact site and refer to them by label. Calls follow redirects only within the same origin. Commands require an isolated agent account. Pass inputs as values and quote them in the command.

Open a failed run to see which step stopped. Fix the cause before retrying. If an outside service might already have accepted a request, check there first. A previous version can be restored from the automation’s history.
