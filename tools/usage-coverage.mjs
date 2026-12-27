// Run locally on an authorized snapshot. No SDKs, environment keys, network calls or prices.
import { DatabaseSync } from "node:sqlite";

if (process.argv.length !== 3) {
  console.error("Usage: node tools/usage-coverage.mjs path/to/snapshot.db");
  process.exit(2);
}
const db = new DatabaseSync(process.argv[2], { readOnly: true });
try {
  db.exec("pragma trusted_schema=off; pragma query_only=on");
  // The meter stores UTC dates. Use the same day for all providers. Never print
  // free-form model or provider strings, which can include a private account name.
  const rows = db.prepare(`
    select case provider
        when 'claude-plan' then 'Plan' when 'codex' then 'Plan'
        when 'anthropic-api' then 'Anthropic API'
        when 'own' then 'Custom provider' when 'openrouter' then 'OpenRouter'
        else 'Unclassified' end as route,
      sum(requests) as requests, sum(input) as input, sum(output) as output
    from usage where day = date('now')
    group by 1 order by sum(input + output) desc, route
  `).all();
  console.log(JSON.stringify(rows, null, 2));
} finally { db.close(); }
