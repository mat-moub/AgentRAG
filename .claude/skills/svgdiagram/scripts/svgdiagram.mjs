#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const ENDPOINT = process.env.SVGDIAGRAM_MCP_URL || 'https://api.svgdiagram.ai/rest/v1/mcp';
const TIMEOUT_MS = 60000;

const USAGE = `Usage: node svgdiagram.mjs <command>

  search [words] [--category <id>] [--offset <n>]
                                     Find designs, best match first. No arguments lists starter designs.
  design <id>                        Content schema, writing guidance, options and example content of one design, as JSON.
  icons <word>                       Icon IDs for the icon fields of a design.
  render <id> --parameters <file.json|-> --out <file.svg>
         [--title <text>] [--style clean|mono|color]
         [--font inter|source-sans-3|archivo|barlow-condensed]
         [--palette "#6366f1,#10b981"] [--options '{"name":"value"}']
         [--caption <text> | --no-caption]

Endpoint: ${ENDPOINT} (set SVGDIAGRAM_MCP_URL to change it)`;

class UsageError extends Error {}

function readReply(body, contentType) {
  const payloads = contentType.includes('text/event-stream')
    ? body.split(/\r?\n\r?\n/).map(event => event.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5)).join('\n')).filter(payload => payload.trim())
    : [body];
  try {
    return payloads.map(payload => JSON.parse(payload)).find(message => message.result || message.error);
  } catch {
    return undefined;
  }
}

async function callTool(name, toolArguments) {
  let response;
  let body;
  try {
    response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'MCP-Protocol-Version': '2025-11-25',
        'User-Agent': 'svgdiagram-skill',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: toolArguments } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    body = await response.text();
  } catch (error) {
    throw new Error(`Could not reach ${ENDPOINT}: ${error.cause?.message || error.message}`);
  }
  const reply = readReply(body, response.headers.get('content-type') || '');
  if (reply?.error) throw new Error(reply.error.message || reply.error);
  if (!response.ok || !reply) throw new Error(`Unexpected HTTP ${response.status} response from ${ENDPOINT}`);
  if (reply.result.isError) throw new Error(reply.result.content.map(item => item.text).filter(Boolean).join('\n'));
  return reply.result;
}

function designId(positionals) {
  if (positionals.length !== 1) throw new UsageError('Give exactly one design ID.');
  return positionals[0];
}

function parseJson(text, source) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new UsageError(`${source} is not valid JSON: ${error.message}`);
  }
}

async function readStdin() {
  let text = '';
  for await (const chunk of process.stdin.setEncoding('utf8')) text += chunk;
  return text;
}

async function search({ positionals, values }) {
  const query = positionals.join(' ');
  const offset = Number(values.offset || 0);
  if (!Number.isInteger(offset) || offset < 0) throw new UsageError('--offset takes a whole number, such as 25.');
  const { designs, total } = (await callTool('list_diagram_designs', { ...(query && { query }), ...(values.category && { category: values.category }), ...(offset && { offset }) })).structuredContent;
  if (!designs.length) {
    console.log(total ? `Only ${total} designs match; none are left at offset ${offset}.` : 'No designs match. Describe the shape of the content in other plain words, or list a category with --category.');
    return;
  }
  const scope = query || values.category ? 'designs match' : 'starter designs';
  const shown = `${offset + 1} to ${offset + designs.length}`;
  console.log(total > designs.length ? `${total} ${scope}, best first; showing ${shown}.${offset + designs.length < total ? ` See more with --offset ${offset + designs.length}.` : ''}` : `${total} ${scope}.`);
  for (const { id, categories, usageNote } of designs) console.log(`\n${id} [${categories.join(', ')}]\n  ${usageNote}`);
}

async function design({ positionals }) {
  console.log(JSON.stringify((await callTool('get_diagram_design', { design: designId(positionals) })).structuredContent));
}

async function icons({ positionals }) {
  if (!positionals.length) throw new UsageError('Give a word to search icons for.');
  const query = positionals.join(' ');
  const found = (await callTool('find_diagram_icons', { query })).structuredContent;
  if (!found.icons.length) {
    console.log(`No icons match "${query}". Try one plainer word.`);
    return;
  }
  for (const { id } of found.icons) console.log(id);
  for (const { id, title, use } of found.sets) console.log(`\n${id}: ${title}, for ${use}`);
}

async function render({ positionals, values }) {
  if (!values.parameters) throw new UsageError('render needs --parameters <file.json|->.');
  if (!values.out) throw new UsageError('render needs --out <file.svg>.');
  if (values.caption !== undefined && values['no-caption']) throw new UsageError('Use --caption or --no-caption, not both.');
  const fromStdin = values.parameters === '-';
  const parameters = parseJson(fromStdin ? await readStdin() : await readFile(values.parameters, 'utf8'), fromStdin ? 'Standard input' : values.parameters);
  const caption = values['no-caption'] ? false : values.caption;
  const result = await callTool('render_diagram', {
    design: designId(positionals),
    parameters,
    ...(values.title !== undefined && { title: values.title }),
    ...(values.style && { style: values.style }),
    ...(values.font && { font: values.font }),
    ...(values.palette && { palette: values.palette.split(',').map(color => color.trim()) }),
    ...(values.options && { options: parseJson(values.options, '--options') }),
    ...(caption !== undefined && { caption }),
  });
  const svg = result._meta?.svg;
  if (!svg) throw new Error('The server rendered the diagram but returned no SVG.');
  const file = resolve(values.out);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, svg);
  const { width, height, editUrl } = result.structuredContent;
  console.log(`Saved ${file} (${width} x ${height}, ${Buffer.byteLength(svg)} bytes)`);
  console.log(editUrl ? `Edit link, valid for 30 days: ${editUrl}` : 'No edit link was returned for this render.');
}

const COMMANDS = {
  search: { run: search, options: { category: { type: 'string' }, offset: { type: 'string' } } },
  design: { run: design, options: {} },
  icons: { run: icons, options: {} },
  render: {
    run: render,
    options: {
      parameters: { type: 'string' },
      out: { type: 'string' },
      title: { type: 'string' },
      style: { type: 'string' },
      font: { type: 'string' },
      palette: { type: 'string' },
      options: { type: 'string' },
      caption: { type: 'string' },
      'no-caption': { type: 'boolean' },
    },
  },
};

const [name, ...rest] = process.argv.slice(2);
if (!name || ['help', '--help', '-h'].includes(name)) {
  console.log(USAGE);
} else {
  try {
    const command = COMMANDS[name];
    if (!command) throw new UsageError(`Unknown command ${name}.`);
    await command.run(parseArgs({ args: rest, options: command.options, allowPositionals: true }));
  } catch (error) {
    const isUsageError = error instanceof UsageError || String(error.code).startsWith('ERR_PARSE_ARGS');
    console.error(isUsageError ? `${error.message}\n\n${USAGE}` : error.message);
    process.exitCode = isUsageError ? 2 : 1;
  }
}
