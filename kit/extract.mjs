// Semantic pass through the Claude API: report in, graph model out (structured output).
import Anthropic from '@anthropic-ai/sdk';
import fs from 'node:fs';
import { GRAPH_SCHEMA } from './graph.mjs';

export const MODEL = 'claude-sonnet-5-6';
export const INSTRUCTIONS = fs.readFileSync(new URL('../references/graph.md', import.meta.url), 'utf8');

export async function extractGraph(report, { entry, client = new Anthropic() } = {}) {
  const focus = entry ? `Trace the flow that starts at: ${entry}` : 'Trace the most important request flow.';
  const stream = client.beta.messages.stream({
    model: MODEL,
    max_tokens: 32000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: INSTRUCTIONS,
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: GRAPH_SCHEMA } },
    messages: [{ role: 'user', content: `${focus}\n\n<analysis>\n${JSON.stringify(report)}\n</analysis>` }],
  });
  const message = await stream.finalMessage();
  if (message.stop_reason !== 'end_turn') {
    throw new Error(`Semantic pass stopped early (${message.stop_reason}); no graph was produced.`);
  }
  const text = message.content.findLast((b) => b.type === 'text')?.text;
  if (!text) throw new Error('Semantic pass returned no text.');
  return JSON.parse(text);
}
