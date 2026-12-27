# Checking inference costs locally

Reviewed [Reduce AI Costs at 94ee9be](https://github.com/cheaper-inference/reduce-ai-costs/tree/94ee9bee2fd7565eb6133a60b765414d1d0d027a). Its offline scanner module ran in a clean Node process with read access limited to the module and an archive of Wingman 262455d's src and package.json. It examined 190 files and reported no matched calls or SDKs. This is a coverage gap. It cannot establish zero usage or savings.

The project's strongest idea here is measuring coverage before comparing costs. Wingman wraps SDKs and sends requests through dynamic endpoints. See src/core/ais.ts, src/brain/apart.ts, src/brain/agent.ts and src/brain/own.ts. Embedding and transcription paths in src/core/memory.ts and src/brain/transcribe.ts need separate accounting. Do not count local Winglet or plan traffic as pay-per-token API usage.

## Check the meter

On a machine with an authorized local database snapshot, run `node tools/usage-coverage.mjs path/to/snapshot.db` with Node 22. The tool opens SQLite read-only and prints today's UTC request and token totals by route. A snapshot taken on an earlier day can return an empty list. It never needs credentials or a copy of chat in the repository. Keep the database and output private. The test uses a synthetic database.

This is a partial, unpriced inventory. Some requests use token estimates or a role name in place of a model. Cache reads, cache writes and uncached input are not separate in the current meter. For comparisons, reconcile exact provider, model, cache classes, time window and actual charges against an authorized billing export. Measure successful task cost, retries, first response time and answer quality on identical synthetic requests. Check privacy, retention and supported tools before testing a new endpoint. No new provider, SDK, account or traffic routing is introduced here.
