import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { buildMcpServer } from '../mcp/server.js';
import { getCartView } from '../services/cart.js';
import { systemPrompt } from './prompt.js';

export const MAX_STEPS = 8;
const YES = /\b(yes|yep|yeah|y|ok|okay|sure|confirm|confirmed|go ahead|place it|do it|haan|han|ha|theek hai|thik hai|kar do|karo)\b/i;
const NO = /\b(no|nope|nah|don'?t|do not|stop|cancel|wait|nahi|nahin|mat|ruko)\b/i;
export const userSaidYes = (text) => YES.test(text) && !NO.test(text);

export function newConversation() {
  return { history: [], turn: 0, guard: { previewTurn: null, ackAskedTurn: null }, lastUserText: '' };
}

// MCP gives us full JSON Schema; Gemini's function `parameters` accept only an OpenAPI-style subset and
// reject anything else with a 400 (e.g. exclusiveMinimum, $schema, additionalProperties). Whitelist what it
// understands. The MCP server re-validates every argument against the full schema anyway.
const GEMINI_KEYS = new Set(['type', 'format', 'title', 'description', 'nullable', 'enum', 'properties', 'required', 'items', 'anyOf',
  'minimum', 'maximum', 'minItems', 'maxItems', 'minLength', 'maxLength', 'pattern', 'default']);
export function cleanSchema(node) {
  if (!node || typeof node !== 'object' || Array.isArray(node)) return node;
  const out = {};
  for (const [k, v] of Object.entries(node)) {
    if (!GEMINI_KEYS.has(k)) continue;
    if (k === 'properties') out.properties = Object.fromEntries(Object.entries(v).map(([name, sub]) => [name, cleanSchema(sub)])); // keys here are field names, not keywords
    else if (k === 'items') out.items = cleanSchema(v);
    else if (k === 'anyOf') out.anyOf = v.map(cleanSchema);
    else out[k] = v;
  }
  return out;
}
export const toDeclaration = (t) => ({ name: t.name, description: t.description, parameters: cleanSchema(t.inputSchema) });

const parseResult = (r) => {
  if (r.structuredContent) return r.structuredContent;
  const t = r.content?.[0]?.text ?? '';
  try { return JSON.parse(t); } catch { return { error: 'TOOL_ERROR', message: t }; }
};

/**
 * One user turn. The model may call tools several times; we execute them through an in-process MCP
 * client against the very same MCP server that external clients use, so Genie has no private back door.
 *
 * Code-level rule (not prompt): place_order is refused unless a preview_order happened in an EARLIER
 * turn, i.e. a human message arrived after the preview, and that message is not a "no".
 */
export async function runTurn({ user, conversation, text, llm, emit = () => {} }) {
  const startLen = conversation.history.length;
  const guardBackup = { ...conversation.guard };
  conversation.turn += 1;
  const turn = conversation.turn;
  conversation.history.push({ role: 'user', text });

  const server = buildMcpServer(user);
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'genie', version: '1.0.0' });
  await Promise.all([server.connect(serverT), client.connect(clientT)]);

  const stats = { llmCalls: 0, toolCalls: 0, tools: [], usage: { input: 0, output: 0 }, blocked: [] };
  let finalText = '';
  try {
    const { tools } = await client.listTools();
    const declarations = tools.map(toDeclaration);
    const system = systemPrompt(user);

    for (let step = 0; step < MAX_STEPS; step++) {
      const lastStep = step === MAX_STEPS - 1;
      const out = await llm.generate({
        system: lastStep ? `${system}\n\nYou have used all your tool calls for this turn. Do NOT call tools. Answer the user now: say plainly what you found or could not find, and offer the closest option or ask which condition they would like to relax.` : system,
        history: conversation.history, tools: declarations, toolsEnabled: !lastStep,
        onText: (delta) => emit('text', { delta }),
      });
      stats.llmCalls += 1;
      stats.usage.input += out.usage?.input ?? 0;
      stats.usage.output += out.usage?.output ?? 0;
      const strayCalls = lastStep && out.toolCalls?.length; // model ignored "no tools": drop the calls so history never holds one without a result
      conversation.history.push({ role: 'model', text: out.text || '', toolCalls: strayCalls ? [] : out.toolCalls || [], raw: strayCalls ? undefined : out.raw });
      if (!out.toolCalls?.length || lastStep) { finalText = out.text || ''; break; }

      const results = [];
      for (const call of out.toolCalls) {
        const id = call.id || `${call.name}-${stats.toolCalls}`;
        emit('tool_call', { id, name: call.name, args: call.args });
        stats.toolCalls += 1;
        stats.tools.push(call.name);

        let data; let isError = false;
        const g = conversation.guard;
        const confirmedPreview = g.previewTurn != null && g.previewTurn < turn && userSaidYes(text);
        // A flagged (>₹2000 / over budget) order needs a SECOND human yes: acknowledge=true is only
        // accepted if the user was asked again in an earlier turn.
        const wantsAck = call.name === 'place_order' && call.args?.acknowledge === true;
        const ackConfirmed = g.ackAskedTurn != null && g.ackAskedTurn < turn;
        if (call.name === 'place_order' && !confirmedPreview) {
          isError = true;
          data = {
            error: 'USER_CONFIRMATION_REQUIRED',
            message: g.previewTurn == null
              ? 'No preview has been shown to the user. Call preview_order, show it, and wait for their yes.'
              : 'The user has not said yes to the preview in this message. Show/repeat the preview and wait for an explicit yes.',
          };
          stats.blocked.push('place_order');
        } else if (wantsAck && !ackConfirmed) {
          isError = true;
          g.ackAskedTurn = turn;
          data = { error: 'SECOND_CONFIRMATION_REQUIRED', message: 'Do not set acknowledge=true on your own. Tell the user the total and why this order is flagged, ask them to confirm again, and wait for their next message.' };
          stats.blocked.push('place_order');
        } else {
          const r = await client.callTool({ name: call.name, arguments: call.args || {} });
          data = parseResult(r); isError = !!r.isError;
          if (isError && data.error === 'ACKNOWLEDGEMENT_REQUIRED') g.ackAskedTurn = turn;
          if (!isError) {
            if (call.name === 'preview_order') conversation.guard.previewTurn = turn;
            if (['add_to_cart', 'place_order'].includes(call.name)) { conversation.guard.previewTurn = null; conversation.guard.ackAskedTurn = null; } // cart changed / done
            if (call.name === 'place_order') emit('order', data);
          }
        }
        emit('tool_result', { id, name: call.name, isError, data });
        results.push({ id, name: call.name, response: data, isError });
      }
      conversation.history.push({ role: 'tool', results });
    }
    if (!finalText && conversation.history.at(-1)?.role === 'tool') {
      finalText = 'I got stuck going back and forth. Could you tell me again what you would like?';
      emit('text', { delta: finalText });
    }
    emit('cart', await getCartView(user));
    return { text: finalText, stats };
  } catch (e) {
    // Roll the conversation back so a failed turn can't leave a dangling tool call in history.
    conversation.history.length = startLen;
    conversation.guard = guardBackup;
    conversation.turn -= 1;
    throw e;
  } finally {
    await client.close().catch(() => {});
    await server.close().catch(() => {});
  }
}