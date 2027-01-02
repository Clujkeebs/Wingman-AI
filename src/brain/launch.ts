// These are milestones, never permission grants. Each has to leave something the owner can check.
export const launchPlan = [
  ["Draft the product brief", "A user, problem, first useful feature and acceptance test are written down."],
  ["Build the first working version", "The main user journey runs. Save the project location and how to start it."],
  ["Test and prepare the release", "The tests, known limits, privacy checks and install or preview link are recorded."],
  ["Prepare the launch page and search listing", "Check the page, page title, search description, link preview and call to action."],
  ["Write the launch article and social posts", "Save drafts with verified claims. Record URLs only for posts actually published."],
  ["Prepare an ad experiment", "Save the audience, copy, proposed spend, success metric and stop condition. No spending without approval."],
  ["Plan outreach and follow up", "Use eligible contacts only. Track opt-outs and previous contact. Record drafts, replies and agreed meeting times separately."],
  ["Review results and pick the next improvement", "Record actual results or what is still unmeasured. Leave the owner links and one next experiment."]
] as const;

export const launchBrief = "Work through the launch list. Respect the owner's scope. A plan is not permission to publish, contact people, book meetings or spend. Use colleague to ask specialists for independent work. Keep going on other items while waiting. Hand over one distinct evidence file per milestone with give_file and start each my_list proof with its file #ID. These files prove only delivery. Save evidence with my_list and keep a deduplicated follow-up table with my_data. Use connected services only as authorized. For an unavailable service, prepare the draft and report what remains. If asked to monitor replies, set a specific my_routines rule. Never claim drafts went live, customers signed up or meetings were booked without evidence.";
