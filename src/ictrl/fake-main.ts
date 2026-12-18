// `npm run fake-runner [port]`: a fake iPad speaking the real iCTRL protocol, for demos and evals.
import { FakeRunner } from "./fake-runner.js";
const port = Number(process.argv[2] ?? 8200);
new FakeRunner({ autoApprove: true }).listen(port).then(h => console.log(`fake iCTRL runner on ${h}`));
