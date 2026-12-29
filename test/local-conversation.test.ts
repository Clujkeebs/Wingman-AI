import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as source from "../src/core/mini.ts";

const bundled = runInNewContext(readFileSync("ios/Wingman/Local/mini.js", "utf8") + "\n;Mini") as typeof source;
const cases = {
  question: [
    "What is an NFT?", "What's a non-fungible token?", "How do NFTs work?", "What are NFTs?",
    "Tell me about NFTs", "Explain an NFT like I'm twelve", "NFTs?", "Is an NFT the same as owning the art?",
    "What does minting mean?", "Can you explain fractional ownership?", "Explain why the sky looks blue.",
    "Why do leaves turn yellow?", "Who wrote Pride and Prejudice?", "How does a Wi-Fi router work?",
    "What is a stock split?", "What is an exchange rate?", "What does floor price mean?", "How do I spot a scam?",
    "Do I own copyright if I buy one?", "Can an artist sell multiple editions?", "And why?", "What about royalties?",
    "How is a token different from a coin?", "Could you tell me about photosynthesis?", "Where does rain come from?"
  ],
  lookup: [
    "What's the floor price of this collection?", "What are NFTs worth right now?", "What’s the latest on NFTs?",
    "How much is ETH today?", "Who won the game last night?", "Look up the latest NFT prices",
    "Search the web for token prices", "What's the weather in Seattle?", "Tell me today's news",
    "What is the live exchange rate?", "What is the current price of gold?", "Any news about that today?",
    "How much does this cost now?", "Find the latest announcements", "Who’s winning right now?"
  ],
  other: [
    "Open Maps", "Stop", "Don't send the email", "Cancel", "What is on my calendar tomorrow?",
    "Show my reminders", "Check my inbox", "Can you open Mail?", "What is on my screen?",
    "Who sent my last email?", "Write a note about NFTs", "Draft a reply about today's news",
    "Please remind me to check prices", "Send me the latest headlines", "Set a timer for five minutes",
    "Explain NFTs and then send the answer to Leo", "Summarize this: what is an NFT?", "Yes", "No, the second one",
    "What time is it?", "What’s my next appointment?", "What's in my files?", "Will you buy this for me?",
    "Translate: what are NFTs worth today?", "What is 8 * 9?"
  ]
} as const;
for (const [kind, inputs] of Object.entries(cases)) {
  test("local conversation: " + kind, () => {
    for (const q of inputs) {
      const first = source.first(q, Date.UTC(2026, 11, 28, 12), "UTC");
      if (kind !== "other") assert.equal(first, null, q);
      assert.equal(source.conversation(q), kind, q);
      assert.equal(bundled.conversation(q), kind, "app bundle: " + q);
    }
  });
}
