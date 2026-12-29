/** Regenerates docs/PROMPTS.md from the live prompt, tools and examples. */
import { writeFileSync } from "node:fs";
import { promptReportMarkdown } from "../lib/ai/prompt-catalog";

writeFileSync("docs/PROMPTS.md", promptReportMarkdown());
console.log("docs/PROMPTS.md updated");
